// Copyright 2026 Netko Labs. MIT license.
#include "chrome/browser/toasti/extension_frame_mac.h"

#import <AppKit/AppKit.h>

#include <utility>

#include "ui/base/mojom/window_show_state.mojom.h"
#include "ui/gfx/geometry/rect.h"

namespace toasti {
namespace {
class Frame final : public ExtensionFrame {
 public:
  explicit Frame(base::RepeatingCallback<gfx::Size()> size)
      : size_(std::move(size)) {
    window_ = [[NSWindow alloc] initWithContentRect:NSMakeRect(0, 0, 1, 1)
                                          styleMask:NSWindowStyleMaskBorderless
                                            backing:NSBackingStoreBuffered
                                              defer:YES];
    window_.releasedWhenClosed = NO;
  }

  bool IsActive() const override { return true; }
  bool IsMaximized() const override { return false; }
  bool IsMinimized() const override { return false; }
  bool IsFullscreen() const override { return false; }
  gfx::NativeWindow GetNativeWindow() const override {
    return gfx::NativeWindow(window_);
  }
  gfx::Rect GetRestoredBounds() const override { return GetBounds(); }
  ui::mojom::WindowShowState GetRestoredState() const override {
    return ui::mojom::WindowShowState::kNormal;
  }
  gfx::Rect GetBounds() const override { return gfx::Rect(size_.Run()); }
  bool IsVisible() const override { return true; }
  ui::ZOrderLevel GetZOrderLevel() const override {
    return ui::ZOrderLevel::kNormal;
  }
  // The person's own to do, in the shell.
  void Show() override {}
  void Hide() override {}
  void ShowInactive() override {}
  void Close() override {}
  void Activate() override {}
  void Deactivate() override {}
  void Maximize() override {}
  void Minimize() override {}
  void Restore() override {}
  void SetBounds(const gfx::Rect&) override {}
  void FlashFrame(bool) override {}
  void SetZOrderLevel(ui::ZOrderLevel) override {}

 private:
  base::RepeatingCallback<gfx::Size()> size_;
  NSWindow* __strong window_;
};
}  // namespace

std::unique_ptr<ExtensionFrame> CreateExtensionFrame(
    base::RepeatingCallback<gfx::Size()> size) {
  return std::make_unique<Frame>(std::move(size));
}
}  // namespace toasti
