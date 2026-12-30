// Copyright 2026 Netko Labs. MIT license.
//
// chrome.tabs and chrome.windows, answered with Toasti's one window.
#include <optional>
#include <string>
#include <utility>
#include <vector>

#include "base/strings/pattern.h"
#include "chrome/browser/extensions/extension_tab_util.h"
#include "chrome/browser/toasti/extension_events_mac.h"
#include "chrome/browser/toasti/extension_window_mac.h"
#include "content/public/browser/web_contents.h"
#include "extensions/common/constants.h"
#include "extensions/common/extension.h"
#include "extensions/common/mojom/context_type.mojom.h"
#include "extensions/common/url_pattern_set.h"

namespace toasti {
namespace {
namespace tabs = extensions::api::tabs;
using extensions::ExtensionTabUtil;
using Contents = content::WebContents;

bool Matches(const std::optional<bool>& asked, bool value) {
  return !asked || *asked == value;
}
}  // namespace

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

base::DictValue ExtensionWindow::CreateWindow(
    Contents* moved,
    std::vector<GURL> urls,
    bool background,
    const extensions::Extension* extension,
    extensions::mojom::ContextType context) {
  base::ListValue opened;
  const auto add = [&](Contents* page) {
    opened.Append(ExtensionTab(page, extension, context).ToValue());
  };
  if (moved) {
    // Not one of the extension's windows: closing those must not take a tab
    // the person had.
    if (!background) {
      Show(moved);
    }
    add(moved);
  } else if (urls.empty()) {
    urls.emplace_back();
  }
  for (const auto& url : urls) {
    if (auto* page = Open(
            url, background || !opened.empty(),
            extension ? std::optional(extension->origin()) : std::nullopt)) {
      windows_[page] = extension ? extension->id() : std::string();
      add(page);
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
}  // namespace toasti
