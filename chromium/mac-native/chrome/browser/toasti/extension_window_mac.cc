// Copyright 2026 Netko Labs. MIT license.
#include "chrome/browser/toasti/extension_window_mac.h"

#include <algorithm>
#include <utility>

#include "base/functional/bind.h"
#include "base/strings/pattern.h"
#include "chrome/browser/extensions/api/web_navigation/web_navigation_tab_observer.h"
#include "chrome/browser/extensions/extension_tab_util.h"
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
#include "extensions/common/mojom/context_type.mojom.h"
#include "extensions/common/mojom/view_type.mojom.h"
#include "extensions/common/url_pattern_set.h"

namespace toasti {
namespace {
namespace tabs = extensions::api::tabs;
using extensions::ExtensionTabUtil;
using Contents = content::WebContents;

ExtensionWindow* instance = nullptr;

bool Matches(const std::optional<bool>& asked, bool value) {
  return !asked || *asked == value;
}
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

base::ListValue ExtensionWindow::Query(
    const tabs::Query::Params::QueryInfo& query,
    const extensions::URLPatternSet& urls,
    const extensions::Extension* extension,
    extensions::mojom::ContextType context) {
  base::ListValue found;
  const bool here =
      Matches(query.current_window, true) &&
      Matches(query.last_focused_window, true) &&
      (!query.window_id || *query.window_id == GetWindowId() ||
       *query.window_id == extension_misc::kCurrentWindowId) &&
      (query.window_type == tabs::WindowType::kNone ||
       query.window_type == tabs::WindowType::kNormal);
  if (!here) {
    return found;
  }
  for (auto* page : tabs_->Opened()) {
    const auto tab = ExtensionTab(page, extension, context);
    if (!Matches(query.active, tab.active) ||
        !Matches(query.highlighted, tab.highlighted) ||
        !Matches(query.pinned, tab.pinned) ||
        !Matches(query.audible, tab.audible.value_or(false)) ||
        !Matches(query.muted, page->IsAudioMuted()) ||
        !Matches(query.discarded, tab.discarded) ||
        !Matches(query.frozen, tab.frozen) ||
        !Matches(query.auto_discardable, tab.auto_discardable) ||
        query.group_id.value_or(-1) != -1 ||
        query.split_view_id.value_or(-1) != -1 ||
        (query.index && *query.index != tab.index) ||
        (query.status != tabs::TabStatus::kNone &&
         query.status != tab.status)) {
      continue;
    }
    // An extension that may not see a tab's title or address can't look for
    // it by them either: both are missing from `tab`.
    const bool is_titled =
        !query.title || query.title->empty() ||
        (tab.title && base::MatchPattern(*tab.title, *query.title));
    const bool is_there =
        urls.is_empty() || (tab.url && urls.MatchesURL(GURL(*tab.url))) ||
        (tab.pending_url && urls.MatchesURL(GURL(*tab.pending_url)));
    if (is_titled && is_there) {
      found.Append(tab.ToValue());
    }
  }
  return found;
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

base::DictValue ExtensionWindow::CreateWindow(
    const std::vector<GURL>& urls,
    bool background,
    const extensions::Extension* extension,
    extensions::mojom::ContextType context) {
  base::ListValue opened;
  for (const auto& url : urls.empty() ? std::vector<GURL>{GURL()} : urls) {
    if (auto* page = Open(
            url, background || !opened.empty(),
            extension ? std::optional(extension->origin()) : std::nullopt)) {
      windows_[page] = extension ? extension->id() : std::string();
      opened.Append(ExtensionTab(page, extension, context).ToValue());
    }
  }
  auto window =
      CreateWindowValueForExtension(extension, kDontPopulateTabs, context);
  window.Set(ExtensionTabUtil::kTabsKey, std::move(opened));
  return window;
}

bool ExtensionWindow::CloseWindowsOf(const extensions::Extension* extension) {
  std::vector<Contents*> pages;
  for (const auto& [page, id] : windows_) {
    if (extension && id == extension->id()) {
      pages.push_back(page);
    }
  }
  for (auto* page : pages) {
    page->Close();
  }
  return !pages.empty();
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

base::DictValue ExtensionWindow::CreateWindowValueForExtension(
    const extensions::Extension* extension,
    PopulateTabBehavior populate,
    extensions::mojom::ContextType context) const {
  const gfx::Size size = tabs_->PageSize();
  auto window = base::DictValue()
                    .Set("id", GetWindowId())
                    .Set("type", GetWindowTypeText())
                    .Set("state", "normal")
                    .Set("focused", true)
                    .Set("incognito", false)
                    .Set("alwaysOnTop", false)
                    .Set("left", 0)
                    .Set("top", 0)
                    .Set("width", size.width())
                    .Set("height", size.height());
  if (populate == kPopulateTabs) {
    window.Set(ExtensionTabUtil::kTabsKey, CreateTabList(extension, context));
  }
  return window;
}

base::ListValue ExtensionWindow::CreateTabList(
    const extensions::Extension* extension,
    extensions::mojom::ContextType context) const {
  base::ListValue list;
  for (auto* page : tabs_->Opened()) {
    list.Append(ExtensionTab(page, extension, context).ToValue());
  }
  return list;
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
