// Copyright 2026 Netko Labs. MIT License (dashi-browser's LICENSE).

#include "chrome/browser/dashi/dashi_bridge.h"

#include <sys/socket.h>
#include <sys/un.h>
#include <unistd.h>

#include <cstring>
#include <utility>
#include <vector>

#include "base/containers/span.h"
#include "base/functional/bind.h"
#include "base/logging.h"
#include "base/posix/eintr_wrapper.h"
#include "base/strings/utf_string_conversions.h"
#include "base/task/single_thread_task_runner.h"
#include "chrome/browser/ui/browser_window/public/browser_window_interface.h"
#include "chrome/browser/ui/browser_window/public/browser_window_interface_iterator.h"
#include "chrome/browser/ui/navigator/browser_navigator.h"
#include "chrome/browser/ui/navigator/browser_navigator_params.h"
#include "chrome/browser/ui/tabs/tab_strip_model.h"
#include "chrome/browser/ui/tabs/tab_enums.h"
#include "components/sessions/content/session_tab_helper.h"
#include "content/public/browser/navigation_controller.h"
#include "content/public/browser/reload_type.h"
#include "content/public/browser/web_contents.h"
#include "ui/base/page_transition_types.h"
#include "ui/base/window_open_disposition.h"
#include "ui/native_theme/native_theme.h"
#include "url/url_constants.h"

namespace dashi {

namespace {

base::ScopedFD ConnectTo(const base::FilePath& path) {
  sockaddr_un address = {};
  address.sun_family = AF_UNIX;
  if (path.value().size() >= sizeof(address.sun_path)) {
    LOG(ERROR) << "dashi: the bridge's socket path is too long";
    return {};
  }
  base::span(address.sun_path)
      .first(path.value().size())
      .copy_from(base::span(path.value()));
  base::ScopedFD fd(
      socket(AF_UNIX, SOCK_STREAM | SOCK_CLOEXEC | SOCK_NONBLOCK, 0));
  if (!fd.is_valid() ||
      HANDLE_EINTR(connect(fd.get(), reinterpret_cast<sockaddr*>(&address),
                           sizeof(address))) != 0) {
    PLOG(ERROR) << "dashi: no shell at " << path;
    return {};
  }
  return fd;
}

}  // namespace

DashiBridge::DashiBridge(const base::FilePath& socket)
    : fd_(ConnectTo(socket)) {
  if (!fd_.is_valid()) {
    return;
  }
  read_watch_ = base::FileDescriptorWatcher::WatchReadable(
      fd_.get(), base::BindRepeating(&DashiBridge::OnReadable,
                                     base::Unretained(this)));
  Write(bridge::EncodeHello());
  tracker_.Init();
  ScheduleTabs();
}

DashiBridge::~DashiBridge() = default;

bool DashiBridge::ShouldTrackBrowser(BrowserWindowInterface* browser) {
  return fd_.is_valid() &&
         browser->GetType() == BrowserWindowInterface::TYPE_NORMAL;
}

void DashiBridge::OnTabStripModelChanged(
    TabStripModel* tab_strip_model,
    const TabStripModelChange& change,
    const TabStripSelectionChange& selection) {
  ScheduleTabs();
}

void DashiBridge::OnTabChangedAt(tabs::TabInterface* tab,
                                 TabChangeType change_type) {
  ScheduleTabs();
}

void DashiBridge::ScheduleTabs() {
  if (tabs_scheduled_ || !fd_.is_valid()) {
    return;
  }
  tabs_scheduled_ = true;
  base::SingleThreadTaskRunner::GetCurrentDefault()->PostTask(
      FROM_HERE,
      base::BindOnce(&DashiBridge::SendTabs, weak_factory_.GetWeakPtr()));
}

void DashiBridge::SendTabs() {
  tabs_scheduled_ = false;
  std::vector<bridge::Tab> tabs;
  for (BrowserWindowInterface* browser : GetAllBrowserWindowInterfaces()) {
    if (!ShouldTrackBrowser(browser)) {
      continue;
    }
    TabStripModel* model = browser->GetTabStripModel();
    for (int i = 0; i < model->count(); ++i) {
      content::WebContents* contents = model->GetWebContentsAt(i);
      bridge::Tab tab;
      tab.id = sessions::SessionTabHelper::IdForTab(contents).id();
      tab.window = browser->GetSessionID().id();
      tab.title = base::UTF16ToUTF8(contents->GetTitle());
      tab.url = contents->GetVisibleURL().spec();
      tab.loading = contents->IsLoading();
      tab.can_go_back = contents->GetController().CanGoBack();
      tab.can_go_forward = contents->GetController().CanGoForward();
      tab.active = i == model->active_index();
      tabs.push_back(std::move(tab));
    }
  }
  Write(bridge::EncodeTabs(tabs));
}

std::optional<DashiBridge::Found> DashiBridge::FindTab(int32_t id) {
  for (BrowserWindowInterface* browser : GetAllBrowserWindowInterfaces()) {
    if (!ShouldTrackBrowser(browser)) {
      continue;
    }
    TabStripModel* model = browser->GetTabStripModel();
    for (int i = 0; i < model->count(); ++i) {
      content::WebContents* contents = model->GetWebContentsAt(i);
      if (sessions::SessionTabHelper::IdForTab(contents).id() == id) {
        return Found{model, i, contents};
      }
    }
  }
  return std::nullopt;
}

void DashiBridge::Handle(const bridge::Command& command) {
  if (command.kind == bridge::CommandKind::kColorScheme) {
    // The shell's light or dark, for every page's `prefers-color-scheme`
    // and Chrome's own controls; it takes over from --force-dark-mode.
    ui::NativeTheme::SetPreferredColorSchemeOverride(
        command.dark ? ui::NativeTheme::PreferredColorScheme::kDark
                     : ui::NativeTheme::PreferredColorScheme::kLight);
    return;
  }
  std::optional<Found> found;
  if (command.tab) {
    found = FindTab(*command.tab);
    if (!found) {
      return;  // closed meanwhile
    }
  }
  switch (command.kind) {
    case bridge::CommandKind::kGo: {
      const auto transition = ui::PageTransitionFromInt(
          ui::PAGE_TRANSITION_TYPED | ui::PAGE_TRANSITION_FROM_ADDRESS_BAR);
      if (found) {
        content::NavigationController::LoadURLParams params(command.url);
        params.transition_type = transition;
        found->contents->GetController().LoadURLWithParams(params);
        return;
      }
      BrowserWindowInterface* browser =
          GetLastActiveBrowserWindowInterfaceWithAnyProfile();
      if (!browser) {
        return;
      }
      NavigateParams params(browser, command.url, transition);
      params.disposition = WindowOpenDisposition::kNewForegroundTab;
      Navigate(&params);
      return;
    }
    case bridge::CommandKind::kBack:
      if (found->contents->GetController().CanGoBack()) {
        found->contents->GetController().GoBack();
      }
      return;
    case bridge::CommandKind::kForward:
      if (found->contents->GetController().CanGoForward()) {
        found->contents->GetController().GoForward();
      }
      return;
    case bridge::CommandKind::kReload:
      found->contents->GetController().Reload(content::ReloadType::NORMAL,
                                              true);
      return;
    case bridge::CommandKind::kStop:
      found->contents->Stop();
      return;
    case bridge::CommandKind::kClose:
      // A window's last tab stays, blank: closing it would close the window
      // the shell shows, and with it Chrome.
      if (found->model->count() == 1) {
        found->contents->GetController().LoadURL(
            GURL(url::kAboutBlankURL), content::Referrer(),
            ui::PAGE_TRANSITION_AUTO_TOPLEVEL, std::string());
        return;
      }
    {
      // `found` points at the tab: let it go before the tab does.
      TabStripModel* model = found->model;
      const int index = found->index;
      found.reset();
      model->CloseWebContentsAt(index, TabCloseTypes::CLOSE_USER_GESTURE);
      return;
    }
    case bridge::CommandKind::kActivate:
      found->model->ActivateTabAt(found->index);
      return;
    case bridge::CommandKind::kColorScheme:
      return;  // handled above
  }
}

void DashiBridge::OnReadable() {
  char chunk[4096];
  ssize_t got = HANDLE_EINTR(read(fd_.get(), chunk, sizeof(chunk)));
  if (got < 0 && (errno == EAGAIN || errno == EWOULDBLOCK)) {
    return;
  }
  if (got <= 0) {
    LOG(WARNING) << "dashi: the shell went away";
    Disconnect();
    return;
  }
  read_buffer_.append(chunk, static_cast<size_t>(got));
  size_t end;
  while ((end = read_buffer_.find('\n')) != std::string::npos) {
    std::string line = read_buffer_.substr(0, end);
    read_buffer_.erase(0, end + 1);
    if (std::optional<bridge::Command> command = bridge::ParseCommand(line)) {
      Handle(*command);
    } else {
      LOG(WARNING) << "dashi: a bridge line that isn't a command";
    }
    if (!fd_.is_valid()) {
      return;
    }
  }
  if (read_buffer_.size() > bridge::kMaxLine) {
    LOG(ERROR) << "dashi: the shell sent a line too long";
    Disconnect();
  }
}

void DashiBridge::Write(std::string bytes) {
  if (!fd_.is_valid()) {
    return;
  }
  write_buffer_.append(bytes);
  Flush();
}

void DashiBridge::Flush() {
  while (!write_buffer_.empty()) {
    ssize_t sent = HANDLE_EINTR(send(fd_.get(), write_buffer_.data(),
                                     write_buffer_.size(), MSG_NOSIGNAL));
    if (sent < 0 && (errno == EAGAIN || errno == EWOULDBLOCK)) {
      if (!write_watch_) {
        write_watch_ = base::FileDescriptorWatcher::WatchWritable(
            fd_.get(), base::BindRepeating(&DashiBridge::OnWritable,
                                           base::Unretained(this)));
      }
      return;
    }
    if (sent <= 0) {
      PLOG(WARNING) << "dashi: can't write to the shell";
      Disconnect();
      return;
    }
    write_buffer_.erase(0, static_cast<size_t>(sent));
  }
  write_watch_.reset();
}

void DashiBridge::OnWritable() {
  Flush();
}

void DashiBridge::Disconnect() {
  read_watch_.reset();
  write_watch_.reset();
  fd_.reset();
  read_buffer_.clear();
  write_buffer_.clear();
}

}  // namespace dashi
