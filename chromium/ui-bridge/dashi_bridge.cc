// Copyright 2026 Netko Labs. MIT License (dashi-browser's LICENSE).

#include "chrome/browser/dashi/dashi_bridge.h"

#include "chrome/browser/dashi/dashi_library.h"
#include "chrome/browser/dashi/dashi_shell_ui.h"

#include <sys/socket.h>
#include <sys/un.h>
#include <unistd.h>

#include <algorithm>
#include <cstring>
#include <utility>
#include <vector>

#include "base/containers/span.h"
#include "base/functional/bind.h"
#include "base/logging.h"
#include "base/posix/eintr_wrapper.h"
#include "base/process/kill.h"
#include "base/strings/utf_string_conversions.h"
#include "base/task/single_thread_task_runner.h"
#include "chrome/browser/lifetime/application_lifetime.h"
#include "chrome/browser/lifetime/browser_shutdown.h"
#include "chrome/browser/profiles/profile.h"
#include "chrome/browser/profiles/profile_manager.h"
#include "chrome/browser/ui/browser_window/public/browser_window_interface.h"
#include "chrome/browser/ui/browser_window/public/browser_window_interface_iterator.h"
#include "chrome/browser/ui/exclusive_access/exclusive_access_manager.h"
#include "chrome/browser/ui/navigator/browser_navigator.h"
#include "chrome/browser/ui/navigator/browser_navigator_params.h"
#include "chrome/browser/ui/tabs/tab_strip_model.h"
#include "chrome/browser/ui/tabs/tab_enums.h"
#include "chrome/browser/ui/tabs/tab_muted_utils.h"
#include "components/favicon/content/content_favicon_driver.h"
#include "components/find_in_page/find_notification_details.h"
#include "components/find_in_page/find_types.h"
#include "components/sessions/content/session_tab_helper.h"
#include "components/tabs/public/tab_interface.h"
#include "content/public/browser/devtools_agent_host.h"
#include "content/public/browser/navigation_controller.h"
#include "content/public/browser/reload_type.h"
#include "content/public/browser/render_widget_host_view.h"
#include "content/public/browser/web_contents.h"
#include "content/public/browser/web_contents_observer.h"
#include "ui/base/page_transition_types.h"
#include "ui/base/window_open_disposition.h"
#include "ui/gfx/codec/png_codec.h"
#include "ui/gfx/image/image.h"
#include "ui/gfx/image/image_skia.h"
#include "ui/gfx/image/image_skia_rep.h"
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

// Why a tab's renderer is gone, for the shell's "page crashed"; empty while
// it runs. A tab discarded to save memory isn't crashed: it reloads when shown.
std::string CrashReason(content::WebContents* contents) {
  if (!contents->IsCrashed()) {
    return std::string();
  }
  switch (contents->GetCrashedStatus()) {
    case base::TERMINATION_STATUS_OOM:
      return "oom";
    case base::TERMINATION_STATUS_PROCESS_WAS_KILLED:
      return "killed";
    default:
      return "crashed";
  }
}

}  // namespace

// What the bridge keeps per tab: its favicon, encoded once per image, and a
// nudge to send the tabs as its page loads.
class DashiBridge::TabWatcher : public content::WebContentsObserver {
 public:
  TabWatcher(DashiBridge* bridge, content::WebContents* contents)
      : content::WebContentsObserver(contents), bridge_(bridge) {}

  // The favicon as a data: URL at the page's scale, or empty for none.
  const std::string& Favicon() {
    content::WebContents* contents = web_contents();
    auto* driver = contents ? favicon::ContentFaviconDriver::FromWebContents(
                                  contents)
                            : nullptr;
    if (!driver || !driver->FaviconIsValid()) {
      favicon_ = gfx::ImageSkia();
      favicon_url_.clear();
      return favicon_url_;
    }
    gfx::ImageSkia image = driver->GetFavicon().AsImageSkia();
    if (image.isNull()) {
      favicon_url_.clear();
    } else if (!image.BackedBySameObjectAs(favicon_)) {
      content::RenderWidgetHostView* view =
          contents->GetRenderWidgetHostView();
      const float scale = view ? view->GetDeviceScaleFactor() : 1.0f;
      std::optional<std::vector<uint8_t>> png =
          gfx::PNGCodec::EncodeBGRASkBitmap(
              image.GetRepresentation(scale).GetBitmap(),
              /*discard_transparency=*/false);
      favicon_url_ = png ? bridge::FaviconDataUrl(*png) : std::string();
    }
    favicon_ = image;
    return favicon_url_;
  }

  // content::WebContentsObserver:
  void LoadProgressChanged(double progress) override { bridge_->ScheduleTabs(); }
  void PrimaryMainFrameRenderProcessGone(
      base::TerminationStatus status) override {
    bridge_->ScheduleTabs();
  }
  // The shell's speaker: a tab starting or stopping sound, or (un)muted.
  void OnAudioStateChanged(bool audible) override { bridge_->ScheduleTabs(); }
  void DidUpdateAudioMutingState(bool muted) override {
    bridge_->ScheduleTabs();
  }

 private:
  raw_ptr<DashiBridge> bridge_;
  gfx::ImageSkia favicon_;
  std::string favicon_url_;
};

DashiBridge::DashiBridge(const base::FilePath& socket)
    : fd_(ConnectTo(socket)) {
  if (!fd_.is_valid()) {
    return;
  }
  read_watch_ = base::FileDescriptorWatcher::WatchReadable(
      fd_.get(), base::BindRepeating(&DashiBridge::OnReadable,
                                     base::Unretained(this)));
  Write(bridge::EncodeHello());
  ui_ = std::make_unique<ShellUi>(this);
  if (Profile* profile = ProfileManager::GetLastUsedProfileIfLoaded()) {
    library_ = std::make_unique<Library>(this, profile->GetOriginalProfile());
  }
  tracker_.Init();
  ScheduleTabs();
}

DashiBridge::~DashiBridge() {
  library_.reset();
  ui_.reset();
}

// static
int32_t DashiBridge::TabId(content::WebContents* contents) {
  return sessions::SessionTabHelper::IdForTab(contents).id();
}

void DashiBridge::WriteMessage(base::DictValue message) {
  Write(bridge::EncodeMessage(std::move(message)));
}

bool DashiBridge::ShouldTrackBrowser(BrowserWindowInterface* browser) {
  return fd_.is_valid() &&
         browser->GetType() == BrowserWindowInterface::TYPE_NORMAL;
}

void DashiBridge::OnTabStripModelChanged(
    TabStripModel* tab_strip_model,
    const TabStripModelChange& change,
    const TabStripSelectionChange& selection) {
  if (change.type() == TabStripModelChange::kInserted) {
    ScheduleAdopt();
  }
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

void DashiBridge::OnFindResultAvailable(content::WebContents* web_contents) {
  auto* finder = find_in_page::FindTabHelper::FromWebContents(web_contents);
  if (!finder) {
    return;
  }
  const find_in_page::FindNotificationDetails& result = finder->find_result();
  Write(bridge::EncodeFindResult(
      sessions::SessionTabHelper::IdForTab(web_contents).id(),
      std::max(result.number_of_matches(), 0),
      std::max(result.active_match_ordinal(), 0), result.final_update()));
}

void DashiBridge::OnFindTabHelperDestroyed(
    find_in_page::FindTabHelper* helper) {
  finding_.RemoveObservation(helper);
}

DashiBridge::TabWatcher& DashiBridge::WatcherFor(
    content::WebContents* contents) {
  std::unique_ptr<TabWatcher>& watcher = watchers_[contents];
  if (!watcher) {
    watcher = std::make_unique<TabWatcher>(this, contents);
    if (ui_) {
      ui_->OnTabAdded(contents);
    }
  }
  return *watcher;
}

void DashiBridge::SendTabs() {
  tabs_scheduled_ = false;
  // Quitting closes the windows one by one; the shell keeps the last tabs
  // it was told, for its session, rather than an emptying list.
  if (browser_shutdown::IsTryingToQuit() ||
      browser_shutdown::HasShutdownStarted()) {
    return;
  }
  std::vector<bridge::Tab> tabs;
  std::map<content::WebContents*, std::unique_ptr<TabWatcher>> seen;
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
      tab.favicon = WatcherFor(contents).Favicon();
      tab.crashed = CrashReason(contents);
      // Chrome resets its progress once a load is done.
      tab.progress = tab.loading ? contents->GetLoadProgress() : 1.0;
      // The page's target, as CDP names it: kept for the tab's life.
      tab.target = content::DevToolsAgentHost::GetOrCreateFor(contents)->GetId();
      tab.audible = contents->IsCurrentlyAudible();
      tab.muted = contents->IsAudioMuted();
      seen[contents] = std::move(watchers_[contents]);
      tabs.push_back(std::move(tab));
    }
  }
  // Tabs that are gone take their watchers with them.
  watchers_ = std::move(seen);
  Write(bridge::EncodeTabs(tabs));
}

void DashiBridge::ScheduleAdopt() {
  if (adopt_scheduled_ || !fd_.is_valid()) {
    return;
  }
  adopt_scheduled_ = true;
  base::SingleThreadTaskRunner::GetCurrentDefault()->PostTask(
      FROM_HERE,
      base::BindOnce(&DashiBridge::AdoptStrayTabs, weak_factory_.GetWeakPtr()));
}

void DashiBridge::AdoptStrayTabs() {
  adopt_scheduled_ = false;
  // The first normal window is the one the shell's page area shows.
  BrowserWindowInterface* home = nullptr;
  std::vector<BrowserWindowInterface*> strays;
  for (BrowserWindowInterface* browser : GetAllBrowserWindowInterfaces()) {
    if (!ShouldTrackBrowser(browser) || browser->IsDeleteScheduled()) {
      continue;
    }
    if (!home) {
      home = browser;
    } else if (browser->GetProfile() == home->GetProfile()) {
      strays.push_back(browser);
    }
  }
  if (!home) {
    return;
  }
  TabStripModel* to = home->GetTabStripModel();
  for (BrowserWindowInterface* stray : strays) {
    TabStripModel* from = stray->GetTabStripModel();
    const int active = from->active_index();
    // Detaching the last tab closes the stray window.
    for (int moved = 0, count = from->count(); moved < count; ++moved) {
      const bool was_active = moved == active;
      std::unique_ptr<tabs::TabModel> tab = from->DetachTabAtForInsertion(0);
      to->InsertDetachedTabAt(
          to->count(), std::move(tab),
          was_active ? AddTabTypes::ADD_ACTIVE : AddTabTypes::ADD_NONE);
    }
  }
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
  if (command.kind == bridge::CommandKind::kAnswer) {
    if (ui_) {
      ui_->OnAnswer(command.answer);
    }
    return;
  }
  if (command.kind == bridge::CommandKind::kDownload ||
      command.kind == bridge::CommandKind::kHistory ||
      command.kind == bridge::CommandKind::kHistoryDelete ||
      command.kind == bridge::CommandKind::kHistoryClear ||
      command.kind == bridge::CommandKind::kClearData ||
      command.kind == bridge::CommandKind::kDownloadFolder) {
    if (library_) {
      library_->Handle(command);
    }
    return;
  }
  if (command.kind == bridge::CommandKind::kQuit) {
    // Chrome's own quit: its windows stay in the session it restores next
    // time. A signal instead would close them one by one, leaving nothing.
    chrome::AttemptExit();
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
      params.disposition = command.background
                               ? WindowOpenDisposition::kNewBackgroundTab
                               : WindowOpenDisposition::kNewForegroundTab;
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
    case bridge::CommandKind::kExitFullscreen:
      // What Esc does in the page: the shell's Esc, when the page doesn't
      // have the keyboard.
      if (auto* tab = tabs::TabInterface::MaybeGetFromContents(found->contents)) {
        if (auto* manager = ExclusiveAccessManager::From(
                tab->GetBrowserWindowInterface())) {
          manager->ExitExclusiveAccess();
        }
      }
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
    case bridge::CommandKind::kMute:
      // As the speaker on Chrome's own tab does; the tabs go out again when
      // the muting changes (DidUpdateAudioMutingState).
      SetTabAudioMuted(found->contents, command.muted,
                       TabMutedReason::kAudioIndicator, std::string());
      return;
    case bridge::CommandKind::kFind: {
      auto* finder =
          find_in_page::FindTabHelper::FromWebContents(found->contents);
      if (!finder) {
        return;
      }
      if (!finding_.IsObservingSource(finder)) {
        finding_.AddObservation(finder);
      }
      // The same text again goes to the next match, as Chrome's find bar.
      finder->StartFinding(command.text, command.forward,
                           command.case_sensitive, /*find_match=*/true);
      return;
    }
    case bridge::CommandKind::kStopFind:
      if (auto* finder =
              find_in_page::FindTabHelper::FromWebContents(found->contents)) {
        finder->StopFinding(command.activate
                                ? find_in_page::SelectionAction::kActivate
                                : find_in_page::SelectionAction::kKeep);
      }
      return;
    case bridge::CommandKind::kColorScheme:
    case bridge::CommandKind::kQuit:
    case bridge::CommandKind::kAnswer:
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
  // What the shell showed can't be answered any more.
  if (ui_) {
    ui_->DismissAll();
  }
}

}  // namespace dashi
