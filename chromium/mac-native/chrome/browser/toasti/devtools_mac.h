// Copyright 2026 Netko Labs. MIT license.
#ifndef CHROME_BROWSER_TOASTI_DEVTOOLS_MAC_H_
#define CHROME_BROWSER_TOASTI_DEVTOOLS_MAC_H_

#include <optional>
#include <string>

#include "base/memory/raw_ptr.h"
#include "chrome/browser/devtools/devtools_ui_bindings.h"
#include "chrome/browser/toasti/extension_window_mac.h"

namespace toasti {

// Chromium's developer tools for one of Toasti's tabs, in a tab of their own:
// Chrome's window for them (DevToolsWindow) needs a Browser. Their page owns
// this, through its bindings.
class DevTools final : public DevToolsUIBindings::Delegate {
 public:
  using Contents = content::WebContents;

  // Opens the tools for `inspected`, or shows the ones it has.
  static void Open(ExtensionWindow::Tabs* tabs,
                   Contents* inspected,
                   bool is_at_elements);
  // The page `tools` are for; null for any other page.
  static Contents* InspectedBy(Contents* tools);
  // Whether `page` is one of Toasti's tabs. Chromium calls only a Browser's
  // tabs pages, and the tools show nothing of what isn't one.
  static bool IsTab(Contents* page);

  DevTools(const DevTools&) = delete;
  DevTools& operator=(const DevTools&) = delete;

 private:
  DevTools(ExtensionWindow::Tabs* tabs, Contents* page);
  ~DevTools() override;

  // DevToolsUIBindings::Delegate:
  Contents* GetInspectedWebContents() override;
  void ActivateWindow() override;
  void CloseWindow() override;
  void Inspect(scoped_refptr<content::DevToolsAgentHost> host) override {}
  void SetInspectedPageBounds(const gfx::Rect& rect) override {}
  void InspectElementCompleted() override {}
  void SetIsDocked(bool is_docked) override {}
  void OpenInNewTab(const std::string& url,
                    const std::optional<std::string>& initiator_id) override;
  void OpenSearchResultsInNewTab(const std::string& query) override {}
  void SetWhitelistedShortcuts(const std::string& message) override {}
  void SetEyeDropperActive(bool active) override {}
  void OpenNodeFrontend() override {}
  void InspectedContentsClosing() override;
  void OnLoadCompleted() override {}
  void ReadyForTest() override {}
  void ConnectionReady() override {}
  void SetOpenNewWindowForPopups(bool value) override {}
  infobars::ContentInfoBarManager* GetInfoBarManager() override;
  void RenderProcessGone(bool crashed) override {}
  void ShowCertificateViewer(const std::string& cert_chain) override {}
  int GetDockStateForLogging() override;
  int GetOpenedByForLogging() override;
  int GetClosedByForLogging() override;

  raw_ptr<ExtensionWindow::Tabs> tabs_;
  raw_ptr<Contents> page_;
};
}  // namespace toasti
#endif
