// Copyright 2026 Netko Labs. MIT license.
#include "chrome/browser/toasti/extension_popup_mac.h"

#include <utility>

#include "chrome/browser/toasti/extension_window_mac.h"
#include "chrome/browser/ui/extensions/extension_popup_types.h"
#include "chrome/browser/ui/prefs/prefs_tab_helper.h"
#include "components/input/native_web_keyboard_event.h"
#include "content/public/browser/file_select_listener.h"
#include "content/public/browser/navigation_controller.h"
#include "content/public/browser/navigation_handle.h"
#include "content/public/browser/page_navigator.h"
#include "content/public/browser/render_frame_host.h"
#include "content/public/browser/render_widget_host_view.h"
#include "content/public/browser/toasti_mac.h"
#include "content/public/browser/web_contents.h"
#include "extensions/browser/extension_web_contents_observer.h"
#include "extensions/browser/view_type_utils.h"
#include "extensions/common/extension.h"
#include "extensions/common/mojom/view_type.mojom.h"
#include "ui/base/page_transition_types.h"
#include "ui/base/window_open_disposition.h"
#include "ui/events/keycodes/keyboard_codes.h"

namespace toasti {
using Contents = content::WebContents;

ExtensionPopup::ExtensionPopup(content::BrowserContext* context,
                               const GURL& url,
                               const extensions::ExtensionId& extension,
                               content::WebContentsDelegate* browser,
                               base::RepeatingClosure close)
    : extension_(extension),
      browser_(browser),
      close_(std::move(close)),
      page_(Contents::Create(Contents::CreateParams(context))),
      size_(extensions::kExtensionPopupMinSize) {
  Observe(page_.get());
  page_->SetDelegate(this);
  PrefsTabHelper::CreateForWebContents(page_.get());
  extensions::SetViewType(page_.get(),
                          extensions::mojom::ViewType::kExtensionPopup);
  extensions::ExtensionWebContentsObserver::GetForWebContents(page_.get())
      ->dispatcher()
      ->set_delegate(this);
  registry_.Observe(extensions::ExtensionRegistry::Get(context));
  page_->GetController().LoadURL(url, content::Referrer(),
                                 ui::PAGE_TRANSITION_LINK, {});
}

ExtensionPopup::~ExtensionPopup() {
  Observe(nullptr);
  extensions::ExtensionWebContentsObserver::GetForWebContents(page_.get())
      ->dispatcher()
      ->set_delegate(nullptr);
  page_->SetDelegate(nullptr);
}

void ExtensionPopup::Layout(gfx::Size limit, float scale) {
  limit_ = limit;
  limit_.SetToMin(extensions::kExtensionPopupMaxSize);
  limit_.SetToMax(extensions::kExtensionPopupMinSize);
  scale_ = scale;
  Resize();
}

void ExtensionPopup::Place(gfx::Point origin) {
  origin_ = origin;
  Resize();
}

bool ExtensionPopup::IsNewLayer(uint32_t context, gfx::Size pixels) {
  const bool is_new = context != context_ || pixels != pixels_;
  context_ = context;
  pixels_ = pixels;
  return is_new;
}

void ExtensionPopup::Resize() {
  auto* widget = page_->GetRenderWidgetHostView();
  if (!widget || limit_.IsEmpty()) {
    return;
  }
  widget->EnableAutoResize(extensions::kExtensionPopupMinSize, limit_);
  size_.SetToMin(limit_);
  content::toasti::Layout(widget, gfx::Rect(origin_, size_), scale_,
                          /*focused=*/true);
}

void ExtensionPopup::ResizeDueToAutoResize(Contents*, const gfx::Size& size) {
  size_ = size;
  size_.SetToMin(limit_);
  if (auto* widget = page_->GetRenderWidgetHostView()) {
    content::toasti::Layout(widget, gfx::Rect(origin_, size_), scale_,
                          /*focused=*/true);
  }
}

void ExtensionPopup::RenderFrameCreated(content::RenderFrameHost* frame) {
  if (frame == page_->GetPrimaryMainFrame()) {
    Resize();
  }
}

void ExtensionPopup::RenderFrameHostChanged(content::RenderFrameHost*,
                                            content::RenderFrameHost* to) {
  if (to == page_->GetPrimaryMainFrame()) {
    Resize();
  }
}

void ExtensionPopup::PrimaryMainFrameRenderProcessGone(
    base::TerminationStatus) {
  close_.Run();
}

Contents* ExtensionPopup::OpenURLFromTab(
    Contents* source,
    const content::OpenURLParams& params,
    base::OnceCallback<void(content::NavigationHandle&)> callback) {
  // The popup itself stays the extension's.
  if (params.disposition == WindowOpenDisposition::kCurrentTab) {
    return nullptr;
  }
  return browser_->OpenURLFromTab(source, params, std::move(callback));
}

Contents* ExtensionPopup::AddNewContents(
    Contents* source,
    std::unique_ptr<Contents> page,
    const GURL& url,
    WindowOpenDisposition disposition,
    const blink::mojom::WindowFeatures& features,
    bool user_gesture,
    bool* blocked) {
  return browser_->AddNewContents(source, std::move(page), url, disposition,
                                  features, user_gesture, blocked);
}

bool ExtensionPopup::ShouldAllowRendererInitiatedCrossProcessNavigation(
    bool is_outermost_main_frame) {
  return !is_outermost_main_frame;
}

content::JavaScriptDialogManager* ExtensionPopup::GetJavaScriptDialogManager(
    Contents* source) {
  return browser_->GetJavaScriptDialogManager(source);
}

void ExtensionPopup::RunFileChooser(
    content::RenderFrameHost* frame,
    scoped_refptr<content::FileSelectListener> listener,
    const blink::mojom::FileChooserParams& params) {
  browser_->RunFileChooser(frame, std::move(listener), params);
}

bool ExtensionPopup::HandleKeyboardEvent(
    Contents*,
    const input::NativeWebKeyboardEvent& event) {
  if (event.windows_key_code != ui::VKEY_ESCAPE ||
      event.GetType() != input::NativeWebKeyboardEvent::Type::kRawKeyDown) {
    return false;
  }
  close_.Run();
  return true;
}

void ExtensionPopup::CloseContents(Contents*) {
  close_.Run();
}

extensions::WindowController* ExtensionPopup::GetExtensionWindowController() {
  return ExtensionWindow::Get();
}

void ExtensionPopup::OnExtensionUnloaded(content::BrowserContext*,
                                         const extensions::Extension* extension,
                                         extensions::UnloadedExtensionReason) {
  if (extension->id() == extension_) {
    close_.Run();
  }
}
}  // namespace toasti
