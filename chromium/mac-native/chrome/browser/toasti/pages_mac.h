// Copyright 2026 Netko Labs. MIT license.
#ifndef CHROME_BROWSER_TOASTI_PAGES_MAC_H_
#define CHROME_BROWSER_TOASTI_PAGES_MAC_H_

#include <map>
#include <memory>
#include <vector>

#include "base/memory/raw_ptr.h"
#include "base/memory/weak_ptr.h"
#include "chrome/browser/profiles/keep_alive/scoped_profile_keep_alive.h"
#include "chrome/browser/toasti/channel_mac.h"
#include "chrome/browser/toasti/dialogs_mac.h"
#include "chrome/browser/toasti/extension_prompts_mac.h"
#include "chrome/browser/toasti/extension_window_mac.h"
#include "chrome/browser/toasti/files_mac.h"
#include "chrome/browser/toasti/page_menu_mac.h"
#include "chrome/browser/toasti/passkeys_mac.h"
#include "content/public/browser/toasti_mac.h"
#include "content/public/browser/web_contents_delegate.h"
#include "ui/gfx/geometry/point.h"
#include "ui/gfx/geometry/size.h"

class Profile;

namespace toasti {

class ExtensionPopup;
class Library;
class Tab;

// Chromium's pages for the shell, which draws everything around them: one
// embedder over one channel (docs/bridge.md, "macOS").
class Pages final : public Channel,
                    public Dialogs,
                    public Files,
                    public ExtensionPrompts,
                    public Passkeys,
                    public PageMenus,
                    public ExtensionWindow::Tabs,
                    public content::WebContentsDelegate,
                    public content::toasti::LayerClient {
 public:
  explicit Pages(Profile* profile);
  ~Pages() override;

 private:
  using Contents = content::WebContents;

  // Channel:
  void ClosePages() override;
  void Command(const base::DictValue& data) override;

  // Dialogs, Files, ExtensionPrompts, Passkeys and PageMenus:
  int NextRequest() override;
  int ActiveTab() override;
  int TabOf(Contents* page) override;
  void Request(base::DictValue message) override;
  void Inspect(content::RenderFrameHost& frame, gfx::Point at) override;
  void Notify(Contents* page, base::DictValue message) override;

  // ExtensionWindow::Tabs:
  std::vector<Contents*> Opened() const override;
  Contents* ActivePage() const override;
  gfx::Size PageSize() const override;
  Contents* AdoptPage(std::unique_ptr<Contents> page, bool background) override;
  void ShowPage(Contents* page) override;

  // content::WebContentsDelegate:
  void NavigationStateChanged(Contents*, content::InvalidateTypes) override;
  void CloseContents(Contents* page) override;
  Contents* OpenURLFromTab(
      Contents* source,
      const content::OpenURLParams& params,
      base::OnceCallback<void(content::NavigationHandle&)> callback) override;
  Contents* AddNewContents(Contents*,
                           std::unique_ptr<Contents> page,
                           const GURL&,
                           WindowOpenDisposition disposition,
                           const blink::mojom::WindowFeatures&,
                           bool user_gesture,
                           bool* blocked) override;
  content::JavaScriptDialogManager* GetJavaScriptDialogManager(
      Contents*) override;
  bool HandleContextMenu(content::RenderFrameHost& frame,
                         const content::ContextMenuParams& params) override;
  void RunFileChooser(content::RenderFrameHost* frame,
                      scoped_refptr<content::FileSelectListener> listener,
                      const blink::mojom::FileChooserParams& params) override;

  // content::toasti::LayerClient:
  bool Present(content::RenderWidgetHostView* widget,
               uint32_t context,
               gfx::Size pixels,
               float scale) override;

  Contents* Get(int id) const;
  Contents* Create(bool background);
  void Layout(int id);
  void Activate(int id);
  void Close(int id);
  void Changed();
  void Publish();

  void Configure(const base::DictValue& data);
  void Place(const base::DictValue& data);
  void Input(const base::DictValue& data);
  void Go(const base::DictValue& data);
  void Navigate(const base::DictValue& data);
  void ToggleDevTools(int id);
  void ClickExtension(const base::DictValue& data);
  void ClosePopup();

  raw_ptr<Profile> profile_;
  ScopedProfileKeepAlive keep_alive_;
  std::unique_ptr<ExtensionWindow> window_;
  std::map<int, std::unique_ptr<Tab>> tabs_;
  gfx::Point origin_;
  gfx::Size size_{800, 600};
  float scale_ = 1;
  uint32_t context_ = 0;
  gfx::Size pixels_;
  bool focused_ = false;
  bool pending_ = false;
  int next_ = 0;
  int active_ = 0;
  // Over the active tab, one at a time.
  std::unique_ptr<ExtensionPopup> popup_;
  std::unique_ptr<ExtensionPopup> closing_;
  std::unique_ptr<Library> library_;
  base::WeakPtrFactory<Pages> weak_{this};
};
}  // namespace toasti
#endif
