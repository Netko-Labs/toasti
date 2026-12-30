// Copyright 2026 Netko Labs. MIT license.
#ifndef CHROME_BROWSER_TOASTI_EXTENSION_WINDOW_MAC_H_
#define CHROME_BROWSER_TOASTI_EXTENSION_WINDOW_MAC_H_

#include <map>
#include <memory>
#include <optional>
#include <string>
#include <vector>

#include "base/memory/raw_ptr.h"
#include "chrome/browser/extensions/window_controller.h"
#include "chrome/common/extensions/api/tabs.h"
#include "components/sessions/core/session_id.h"
#include "extensions/common/extension_id.h"
#include "ui/gfx/geometry/size.h"
#include "url/origin.h"

namespace content {
class WebContents;
}
namespace extensions {
class URLPatternSet;
}

namespace toasti {

class ExtensionFrame;
class ExtensionTabEvents;

// The one window extensions see (docs/browser.md, "Extensions on the Mac").
// Toasti's tabs belong to no Browser. Chromium's tabs and windows APIs work
// on any WindowController, and chromium/patches/mac/0007-extensions.patch
// sends the few that insist on a Browser here.
class ExtensionWindow final : public extensions::WindowController {
 public:
  class Tabs {
   public:
    // In the order the tabs were opened.
    virtual std::vector<content::WebContents*> Opened() const = 0;
    virtual content::WebContents* ActivePage() const = 0;
    virtual gfx::Size PageSize() const = 0;
    virtual content::WebContents* AdoptPage(
        std::unique_ptr<content::WebContents> page,
        bool background) = 0;
    virtual void ShowPage(content::WebContents* page) = 0;

   protected:
    virtual ~Tabs() = default;
  };

  ExtensionWindow(Tabs* tabs, Profile* profile);
  ~ExtensionWindow() override;

  // Null in a Chromium that isn't Toasti's.
  static ExtensionWindow* Get();
  // `window` when it's Toasti's.
  static ExtensionWindow* From(extensions::WindowController* window);
  // Where an extension may send a tab: pages, files and its own. Chromium's
  // chrome:// pages expect a Browser around them.
  static bool CanOpen(const GURL& url);
  static constexpr char kCannotOpen[] = "Toasti can't open that page in a tab.";

  // `page` is a tab of the browser's from now until it's destroyed.
  void Attach(content::WebContents* page);
  void Activated(content::WebContents* page);

  // What only a window knows about its tab.
  void Describe(content::WebContents* page, extensions::api::tabs::Tab* tab);
  base::ListValue Query(
      const extensions::api::tabs::Query::Params::QueryInfo& query,
      const extensions::URLPatternSet& urls,
      const extensions::Extension* extension,
      extensions::mojom::ContextType context);
  // An empty `url` opens Toasti's new tab. `initiator` is who asked, when it
  // isn't the browser itself. Null when it can't be opened.
  content::WebContents* Open(
      const GURL& url,
      bool background,
      const std::optional<url::Origin>& initiator = std::nullopt);
  content::WebContents* Adopt(std::unique_ptr<content::WebContents> page,
                              bool background);
  void Show(content::WebContents* page);

  // chrome.windows.create: Toasti has one window, so what would be a new one
  // is a tab for each URL. `moved` is the tab to have in it, if any.
  base::DictValue CreateWindow(content::WebContents* moved,
                               std::vector<GURL> urls,
                               bool background,
                               const extensions::Extension* extension,
                               extensions::mojom::ContextType context);
  // chrome.windows.remove: the tabs `extension` opened as windows. False
  // when it has none; an extension can't close the browser.
  bool CloseWindowsOf(const extensions::Extension* extension);

  int GetWindowId() const override;
  std::string GetWindowTypeText() const override;
  void SetFullscreenMode(bool, const GURL&) const override {}
  content::WebContents* GetActiveTab() const override;
  int GetTabCount() const override;
  content::WebContents* GetWebContentsAt(int i) const override;
  bool IsVisibleToTabsAPIForExtension(const extensions::Extension* extension,
                                      bool) const override;
  base::DictValue CreateWindowValueForExtension(
      const extensions::Extension* extension,
      PopulateTabBehavior populate,
      extensions::mojom::ContextType context) const override;
  base::ListValue CreateTabList(
      const extensions::Extension* extension,
      extensions::mojom::ContextType context) const override;
  bool OpenOptionsPage(const extensions::Extension* extension,
                       const GURL& url,
                       bool open_in_tab) override;

 private:
  ExtensionWindow(std::unique_ptr<ExtensionFrame> frame,
                  Tabs* tabs,
                  Profile* profile);

  void Removed(content::WebContents* page);

  std::unique_ptr<ExtensionFrame> frame_;
  raw_ptr<Tabs> tabs_;
  const SessionID id_ = SessionID::NewUnique();
  std::map<content::WebContents*, std::unique_ptr<ExtensionTabEvents>> events_;
  // Tabs opened by chrome.windows.create, by the extension that did.
  std::map<content::WebContents*, extensions::ExtensionId> windows_;
};
}  // namespace toasti
#endif
