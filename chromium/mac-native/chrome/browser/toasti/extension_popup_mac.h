// Copyright 2026 Netko Labs. MIT license.
#ifndef CHROME_BROWSER_TOASTI_EXTENSION_POPUP_MAC_H_
#define CHROME_BROWSER_TOASTI_EXTENSION_POPUP_MAC_H_

#include <memory>

#include "base/functional/callback.h"
#include "base/memory/raw_ptr.h"
#include "base/scoped_observation.h"
#include "base/values.h"
#include "content/public/browser/web_contents_delegate.h"
#include "content/public/browser/web_contents_observer.h"
#include "extensions/browser/extension_function_dispatcher.h"
#include "extensions/browser/extension_registry.h"
#include "extensions/browser/extension_registry_observer.h"
#include "extensions/common/extension_id.h"
#include "ui/gfx/geometry/point.h"
#include "ui/gfx/geometry/size.h"

namespace toasti {

// An extension's popup: a page of its own, as large as it asks to be, which
// the shell shows over the tab (docs/bridge.md, "Extensions"). It isn't a
// tab: chrome.tabs.query from it finds the one beneath.
class ExtensionPopup final
    : public content::WebContentsDelegate,
      public content::WebContentsObserver,
      public extensions::ExtensionFunctionDispatcher::Delegate,
      public extensions::ExtensionRegistryObserver {
 public:
  // `browser` opens the popup's links and shows its dialogs. `close` may
  // delete this.
  ExtensionPopup(content::BrowserContext* context,
                 const GURL& url,
                 const extensions::ExtensionId& extension,
                 content::WebContentsDelegate* browser,
                 base::RepeatingClosure close);
  ~ExtensionPopup() override;

  content::WebContents* page() { return page_.get(); }
  const extensions::ExtensionId& extension() const { return extension_; }
  // At most `limit`, and never more than Chrome gives one.
  void Layout(gfx::Size limit, float scale);
  // Where its top left is on the desktop.
  void Place(gfx::Point origin);
  // Whether the shell has to be told of this layer: not the last one.
  bool IsNewLayer(uint32_t context, gfx::Size pixels);

 private:
  content::WebContents* OpenURLFromTab(
      content::WebContents* source,
      const content::OpenURLParams& params,
      base::OnceCallback<void(content::NavigationHandle&)> callback) override;
  content::WebContents* AddNewContents(
      content::WebContents* source,
      std::unique_ptr<content::WebContents> page,
      const GURL& url,
      WindowOpenDisposition disposition,
      const blink::mojom::WindowFeatures& features,
      bool user_gesture,
      bool* blocked) override;
  bool ShouldAllowRendererInitiatedCrossProcessNavigation(
      bool is_outermost_main_frame) override;
  content::JavaScriptDialogManager* GetJavaScriptDialogManager(
      content::WebContents* source) override;
  void RunFileChooser(content::RenderFrameHost* frame,
                      scoped_refptr<content::FileSelectListener> listener,
                      const blink::mojom::FileChooserParams& params) override;
  bool HandleKeyboardEvent(content::WebContents* source,
                           const input::NativeWebKeyboardEvent& event) override;
  void ResizeDueToAutoResize(content::WebContents* source,
                             const gfx::Size& size) override;
  void CloseContents(content::WebContents* source) override;

  void RenderFrameCreated(content::RenderFrameHost* frame) override;
  void RenderFrameHostChanged(content::RenderFrameHost* from,
                              content::RenderFrameHost* to) override;
  void PrimaryMainFrameRenderProcessGone(
      base::TerminationStatus status) override;

  extensions::WindowController* GetExtensionWindowController() override;

  void OnExtensionUnloaded(content::BrowserContext* context,
                           const extensions::Extension* extension,
                           extensions::UnloadedExtensionReason reason) override;

  void Resize();

  const extensions::ExtensionId extension_;
  raw_ptr<content::WebContentsDelegate> browser_;
  base::RepeatingClosure close_;
  std::unique_ptr<content::WebContents> page_;
  gfx::Point origin_;
  gfx::Size limit_;
  gfx::Size size_;
  float scale_ = 1;
  uint32_t context_ = 0;
  gfx::Size pixels_;
  base::ScopedObservation<extensions::ExtensionRegistry,
                          extensions::ExtensionRegistryObserver>
      registry_{this};
};
}  // namespace toasti
#endif
