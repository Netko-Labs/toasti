// Copyright 2026 Netko Labs. MIT license.
#include "chrome/browser/toasti/extension_window_mac.h"

#include <algorithm>
#include <utility>

#include "base/functional/bind.h"
#include "chrome/browser/extensions/api/web_navigation/web_navigation_tab_observer.h"
#include "chrome/browser/extensions/tab_helper.h"
#include "chrome/browser/extensions/window_controller_list.h"
#include "chrome/browser/profiles/profile.h"
#include "chrome/browser/toasti/extension_events_mac.h"
#include "chrome/browser/toasti/extension_frame_mac.h"
#include "components/sessions/content/session_tab_helper.h"
#include "components/zoom/zoom_controller.h"
#include "content/public/browser/navigation_controller.h"
#include "content/public/browser/site_instance.h"
#include "content/public/browser/web_contents.h"
#include "content/public/common/url_constants.h"
#include "extensions/browser/view_type_utils.h"
#include "extensions/common/constants.h"
#include "extensions/common/extension.h"
#include "extensions/common/mojom/view_type.mojom.h"

namespace toasti {
namespace {
namespace tabs = extensions::api::tabs;
using Contents = content::WebContents;

ExtensionWindow* instance = nullptr;
}  // namespace

ExtensionWindow::ExtensionWindow(Tabs* tabs, Profile* profile)
    : ExtensionWindow(CreateExtensionFrame(base::BindRepeating(
                          &Tabs::PageSize, base::Unretained(tabs))),
                      tabs,
                      profile) {}

ExtensionWindow::ExtensionWindow(std::unique_ptr<ExtensionFrame> frame,
                                 Tabs* tabs,
                                 Profile* profile)
    : extensions::WindowController(frame.get(), profile),
      frame_(std::move(frame)),
      tabs_(tabs) {
  instance = this;
  extensions::WindowControllerList::GetInstance()->AddExtensionWindow(this);
}

ExtensionWindow::~ExtensionWindow() {
  extensions::WindowControllerList::GetInstance()->RemoveExtensionWindow(this);
  instance = nullptr;
}

ExtensionWindow* ExtensionWindow::Get() {
  return instance;
}

ExtensionWindow* ExtensionWindow::From(extensions::WindowController* window) {
  return window && window == instance ? instance : nullptr;
}

bool ExtensionWindow::CanOpen(const GURL& url) {
  return url.SchemeIsHTTPOrHTTPS() || url.SchemeIsFile() ||
         url.IsAboutBlank() || url.SchemeIs(extensions::kExtensionScheme);
}

void ExtensionWindow::Attach(Contents* page) {
  // Before TabHelper, which would make one that keeps the tab in Chrome's
  // own session files.
  sessions::SessionTabHelper::CreateForWebContents(
      page, base::BindRepeating(
                [](Contents*) -> sessions::SessionTabHelperDelegate* {
                  return nullptr;
                }));
  sessions::SessionTabHelper::FromWebContents(page)->SetWindowID(id_);
  extensions::SetViewType(page, extensions::mojom::ViewType::kTabContents);
  extensions::TabHelper::CreateForWebContents(page);
  extensions::WebNavigationTabObserver::CreateForWebContents(page);
  zoom::ZoomController::CreateForWebContents(page);
  events_[page] = std::make_unique<ExtensionTabEvents>(
      page, base::BindOnce(&ExtensionWindow::Removed, base::Unretained(this),
                           base::Unretained(page)));
}

void ExtensionWindow::Activated(Contents* page) {
  events_.at(page)->Activated();
}

void ExtensionWindow::Removed(Contents* page) {
  windows_.erase(page);
  events_.erase(page);
}

void ExtensionWindow::Describe(Contents* page, tabs::Tab* tab) {
  const auto pages = tabs_->Opened();
  const auto it = std::ranges::find(pages, page);
  if (it == pages.end()) {
    return;
  }
  tab->index = it - pages.begin();
  tab->active = tab->selected = tab->highlighted = page == tabs_->ActivePage();
}

Contents* ExtensionWindow::Open(const GURL& url,
                                bool background,
                                const std::optional<url::Origin>& initiator) {
  const bool is_new_tab =
      url.is_empty() ||
      (url.SchemeIs(content::kChromeUIScheme) && url.host() == "newtab");
  const GURL target = is_new_tab ? GURL("about:blank#toasti-newtab") : url;
  if (!CanOpen(target)) {
    return nullptr;
  }
  Contents::CreateParams params(profile());
  params.initially_hidden = true;
  auto* page = tabs_->AdoptPage(Contents::Create(params), background);
  content::NavigationController::LoadURLParams load(target);
  load.transition_type = ui::PAGE_TRANSITION_FROM_API;
  if (initiator && !is_new_tab) {
    load.is_renderer_initiated = true;
    load.initiator_origin = initiator;
    load.source_site_instance =
        content::SiteInstance::CreateForURL(profile(), initiator->GetURL());
  }
  page->GetController().LoadURLWithParams(load);
  return page;
}

Contents* ExtensionWindow::Adopt(std::unique_ptr<Contents> page,
                                 bool background) {
  return tabs_->AdoptPage(std::move(page), background);
}

void ExtensionWindow::Show(Contents* page) {
  tabs_->ShowPage(page);
}

int ExtensionWindow::GetWindowId() const {
  return id_.id();
}

std::string ExtensionWindow::GetWindowTypeText() const {
  return tabs::ToString(tabs::WindowType::kNormal);
}

Contents* ExtensionWindow::GetActiveTab() const {
  return tabs_->ActivePage();
}

int ExtensionWindow::GetTabCount() const {
  return tabs_->Opened().size();
}

Contents* ExtensionWindow::GetWebContentsAt(int i) const {
  const auto pages = tabs_->Opened();
  return i >= 0 && i < static_cast<int>(pages.size()) ? pages[i] : nullptr;
}

bool ExtensionWindow::IsVisibleToTabsAPIForExtension(
    const extensions::Extension* extension,
    bool) const {
  return !extension || !extension->is_platform_app();
}

bool ExtensionWindow::OpenOptionsPage(const extensions::Extension*,
                                      const GURL& url,
                                      bool) {
  for (auto* page : tabs_->Opened()) {
    if (page->GetVisibleURL().GetWithoutRef() == url.GetWithoutRef()) {
      Show(page);
      return true;
    }
  }
  return Open(url, /*background=*/false) != nullptr;
}
}  // namespace toasti
