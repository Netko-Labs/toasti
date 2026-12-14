// Copyright 2026 Netko Labs. MIT License (dashi-browser's LICENSE).

#include "chrome/browser/dashi/dashi_panes.h"

#include <memory>
#include <optional>
#include <utility>

#include "base/command_line.h"
#include "base/files/file_path.h"
#include "base/functional/bind.h"
#include "base/strings/string_number_conversions.h"
#include "base/task/single_thread_task_runner.h"
#include "chrome/browser/profiles/profile.h"
#include "chrome/browser/ui/browser_window/public/browser_window_interface.h"
#include "chrome/browser/ui/browser_window/public/browser_window_interface_iterator.h"
#include "chrome/browser/ui/browser_window/public/create_browser_window.h"
#include "chrome/browser/ui/navigator/browser_navigator.h"
#include "chrome/browser/ui/navigator/browser_navigator_params.h"
#include "chrome/browser/ui/tabs/tab_enums.h"
#include "chrome/browser/ui/tabs/tab_strip_model.h"
#include "chrome/browser/ui/tabs/tab_strip_model_observer.h"
#include "components/sessions/content/session_tab_helper.h"
#include "components/tabs/public/tab_interface.h"
#include "content/public/browser/render_frame_host.h"
#include "content/public/browser/web_contents.h"
#include "content/public/common/referrer.h"
#include "services/network/public/mojom/referrer_policy.mojom-shared.h"
#include "ui/aura/window.h"
#include "ui/aura/window_tree_host.h"
#include "ui/base/base_window.h"
#include "ui/base/page_transition_types.h"
#include "ui/base/window_open_disposition.h"

namespace dashi {

namespace {

// The socket the dashi Ozone platform serves `browser`'s window on: the
// first window's is --dashi-embed-socket, the n-th widget's that path with
// "-<n>" after it (DashiWindowManager::SocketPathFor, which this follows).
std::string SocketOf(BrowserWindowInterface* browser) {
  const base::FilePath first =
      base::CommandLine::ForCurrentProcess()->GetSwitchValuePath(
          "dashi-embed-socket");
  ui::BaseWindow* window = browser->GetWindow();
  gfx::NativeWindow native = window ? window->GetNativeWindow() : nullptr;
  if (first.empty() || !native || !native->GetHost()) {
    return std::string();
  }
  const gfx::AcceleratedWidget widget =
      native->GetHost()->GetAcceleratedWidget();
  if (widget == gfx::kNullAcceleratedWidget) {
    return std::string();
  }
  if (widget == 1) {
    return first.value();
  }
  return first.value() + "-" + base::NumberToString(widget);
}

}  // namespace

Panes::Panes() = default;
Panes::~Panes() = default;

BrowserWindowInterface* Panes::Home() const {
  for (BrowserWindowInterface* browser : GetAllBrowserWindowInterfaces()) {
    if (browser->GetType() == BrowserWindowInterface::TYPE_NORMAL &&
        !browser->IsDeleteScheduled() &&
        RoleOf(browser) == Role::kMain) {
      return browser;
    }
  }
  return nullptr;
}

Panes::Role Panes::RoleOf(const BrowserWindowInterface* browser) const {
  auto it = roles_.find(browser->GetSessionID());
  return it == roles_.end() ? Role::kMain : it->second;
}

bridge::Window Panes::Describe(BrowserWindowInterface* browser) const {
  bridge::Window window;
  window.id = browser->GetSessionID().id();
  switch (RoleOf(browser)) {
    case Role::kMain:
      window.role = "main";
      break;
    case Role::kPane:
      window.role = "pane";
      break;
    case Role::kGlance:
      window.role = "glance";
      break;
  }
  window.socket = SocketOf(browser);
  window.focused =
      browser == GetLastActiveBrowserWindowInterfaceWithAnyProfile();
  return window;
}

BrowserWindowInterface* Panes::NewWindow(BrowserWindowInterface* profile_of,
                                         Role role) {
  BrowserWindowInterface* browser = CreateBrowserWindow(
      BrowserWindowCreateParams(profile_of->GetProfile(), true));
  if (browser) {
    roles_[browser->GetSessionID()] = role;
  }
  return browser;
}

void Panes::MoveInto(TabStripModel* model,
                     int index,
                     BrowserWindowInterface* to) {
  std::unique_ptr<tabs::TabModel> tab = model->DetachTabAtForInsertion(index);
  to->GetTabStripModel()->InsertDetachedTabAt(0, std::move(tab),
                                              AddTabTypes::ADD_ACTIVE);
  // Inactive: the keys stay where the person is until they press the pane
  // (mirin's embed focus activates its window).
  to->GetWindow()->ShowInactive();
}

void Panes::Pane(TabStripModel* model, int index) {
  tabs::TabInterface* tab = model->GetTabAtIndex(index);
  BrowserWindowInterface* from = tab ? tab->GetBrowserWindowInterface() : nullptr;
  if (!from) {
    return;
  }
  switch (RoleOf(from)) {
    case Role::kPane:
      return;
    case Role::kGlance:
      roles_[from->GetSessionID()] = Role::kPane;
      return;
    case Role::kMain:
      break;
  }
  // The page area always shows one of the main window's tabs.
  if (model->count() < 2) {
    return;
  }
  if (BrowserWindowInterface* to = NewWindow(from, Role::kPane)) {
    MoveInto(model, index, to);
  }
}

void Panes::Unpane(TabStripModel* model, int index, bool activate) {
  tabs::TabInterface* tab = model->GetTabAtIndex(index);
  BrowserWindowInterface* from = tab ? tab->GetBrowserWindowInterface() : nullptr;
  BrowserWindowInterface* home = Home();
  if (!from || !home || RoleOf(from) == Role::kMain) {
    return;
  }
  TabStripModel* to = home->GetTabStripModel();
  // Detaching the last tab closes its window.
  to->InsertDetachedTabAt(
      to->count(), model->DetachTabAtForInsertion(index),
      activate ? AddTabTypes::ADD_ACTIVE : AddTabTypes::ADD_NONE);
}

void Panes::Glance(const GURL& url, content::WebContents* opener) {
  OpenLink(url, opener, Role::kGlance);
}

void Panes::PaneLink(const GURL& url, content::WebContents* opener) {
  OpenLink(url, opener, Role::kPane);
}

void Panes::OpenLink(const GURL& url,
                     content::WebContents* opener,
                     Role role) {
  BrowserWindowInterface* home = Home();
  if (!home) {
    return;
  }
  BrowserWindowInterface* glance = NewWindow(home, role);
  if (!glance) {
    return;
  }
  NavigateParams params(glance, url, ui::PAGE_TRANSITION_LINK);
  params.disposition = WindowOpenDisposition::kNewForegroundTab;
  if (opener) {
    params.initiator_origin =
        opener->GetPrimaryMainFrame()->GetLastCommittedOrigin();
    params.referrer = content::Referrer(opener->GetLastCommittedURL(),
                                        network::mojom::ReferrerPolicy::kDefault);
  }
  Navigate(&params);
  glance->GetWindow()->ShowInactive();
}

void Panes::OnSplitAdded(const SplitTabChange& change) {
  const SplitTabChange::AddedChange* added = change.GetAddedChange();
  if (!added || !change.model) {
    return;
  }
  // The tab the link opened is the one that isn't shown.
  tabs::TabInterface* shown = change.model->GetActiveTab();
  for (const auto& [tab, index] : added->tabs()) {
    if (tab != shown && tab->GetContents()) {
      // Not while Chrome is still making the split.
      base::SingleThreadTaskRunner::GetCurrentDefault()->PostTask(
          FROM_HERE,
          base::BindOnce(&Panes::GlanceTab, weak_factory_.GetWeakPtr(),
                         sessions::SessionTabHelper::IdForTab(
                             tab->GetContents())));
    }
  }
}

void Panes::GlanceTab(SessionID id) {
  for (BrowserWindowInterface* browser : GetAllBrowserWindowInterfaces()) {
    TabStripModel* model = browser->GetTabStripModel();
    for (int i = 0; i < model->count(); ++i) {
      tabs::TabInterface* tab = model->GetTabAtIndex(i);
      if (sessions::SessionTabHelper::IdForTab(tab->GetContents()) != id) {
        continue;
      }
      if (std::optional<split_tabs::SplitTabId> split = tab->GetSplit()) {
        model->RemoveSplit(*split);
      }
      // RemoveSplit may have moved it.
      const int index = model->GetIndexOfTab(tab);
      if (index == TabStripModel::kNoTab || model->count() < 2) {
        return;
      }
      if (BrowserWindowInterface* glance = NewWindow(browser, Role::kGlance)) {
        MoveInto(model, index, glance);
      }
      return;
    }
  }
}

}  // namespace dashi
