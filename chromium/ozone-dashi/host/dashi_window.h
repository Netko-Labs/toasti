// Copyright 2026 Netko Labs. MIT License (dashi-browser's LICENSE).

#ifndef UI_OZONE_PLATFORM_DASHI_HOST_DASHI_WINDOW_H_
#define UI_OZONE_PLATFORM_DASHI_HOST_DASHI_WINDOW_H_

#include <memory>
#include <optional>
#include <string>

#include "base/containers/flat_map.h"
#include "base/memory/raw_ptr.h"
#include "base/memory/weak_ptr.h"
#include "base/time/time.h"
#include "ui/gfx/geometry/rect.h"
#include "ui/gfx/geometry/vector2d_f.h"
#include "ui/gfx/native_ui_types.h"
#include "ui/ozone/platform/dashi/host/embed_link.h"
#include "ui/platform_window/platform_window.h"
#include "ui/platform_window/platform_window_delegate.h"

namespace ui {

class DashiBufferManagerHost;
class DashiInputMethod;
class DashiWindowManager;
class FrameSender;
struct DashiBuffer;

// A browser "window": a rectangle inside a Metal window. Its size and scale
// are the Metal host's (Configure), its frames go to the host through its
// socket, and its input comes from the host. There is no toplevel of its
// own: moving, stacking, and decorating are the Metal UI's business.
class DashiWindow : public PlatformWindow, public EmbedLink::Delegate {
 public:
  DashiWindow(PlatformWindowDelegate* delegate,
              DashiWindowManager* manager,
              DashiBufferManagerHost* buffer_manager,
              const gfx::Rect& bounds);
  DashiWindow(const DashiWindow&) = delete;
  DashiWindow& operator=(const DashiWindow&) = delete;
  ~DashiWindow() override;

  gfx::AcceleratedWidget widget() const { return widget_; }
  float scale() const { return scale_; }

  // From the GPU process, through the buffer manager.
  void CommitFrame(uint32_t frame_id, const DashiBuffer& buffer);
  void RetireBuffer(uint32_t buffer_id);

  // PlatformWindow:
  void Show(bool inactive) override;
  void Hide() override;
  void Close() override;
  bool IsVisible() const override;
  void PrepareForShutdown() override;
  void SetBoundsInPixels(const gfx::Rect& bounds) override;
  gfx::Rect GetBoundsInPixels() const override;
  void SetBoundsInDIP(const gfx::Rect& bounds) override;
  gfx::Rect GetBoundsInDIP() const override;
  void SetTitle(const std::u16string& title) override;
  void SetCapture() override;
  void ReleaseCapture() override;
  bool HasCapture() const override;
  void SetFullscreen(bool fullscreen, int64_t target_display_id) override;
  void Maximize() override;
  void Minimize() override;
  void Restore() override;
  PlatformWindowState GetPlatformWindowState() const override;
  void Activate() override;
  void Deactivate() override;
  void SetUseNativeFrame(bool use_native_frame) override;
  bool ShouldUseNativeFrame() const override;
  void SetCursor(scoped_refptr<PlatformCursor> cursor) override;
  void MoveCursorTo(const gfx::Point& location) override;
  void ConfineCursorToBounds(const gfx::Rect& bounds) override;
  void SetRestoredBoundsInDIP(const gfx::Rect& bounds) override;
  gfx::Rect GetRestoredBoundsInDIP() const override;
  void SetWindowIcons(const gfx::ImageSkia& window_icon,
                      const gfx::ImageSkia& app_icon) override;
  void SizeConstraintsChanged() override;

  // The window's input method (it tells the window itself), and what it
  // says the focused field takes: sent to the host, and again on
  // reconnecting.
  void SetInputMethod(DashiInputMethod* input_method);
  void SetTextInput(const embed::TextInput& text_input);

  // EmbedLink::Delegate:
  void OnHostConnected() override;
  void OnHostDisconnected() override;
  void OnHostMessage(const embed::HostMessage& message) override;

 private:
  void OnConfigure(const embed::Configure& configure);
  void OnPointer(const embed::Pointer& pointer);
  void OnScroll(const embed::Scroll& scroll);
  void OnKey(const embed::Key& key);
  void SetActive(bool active);
  void OnPresented(const embed::Presented& presented);
  void OnFrameTaken(uint32_t frame_id, bool presented);
  void SetState(PlatformWindowState state);

  const raw_ptr<PlatformWindowDelegate> delegate_;
  const raw_ptr<DashiWindowManager> manager_;
  const raw_ptr<DashiBufferManagerHost> buffer_manager_;
  gfx::AcceleratedWidget widget_ = gfx::kNullAcceleratedWidget;
  gfx::Rect bounds_;
  float scale_ = 1.f;
  bool visible_ = false;
  bool active_ = false;
  // The pointer's shape the host was told (or will be, once it connects).
  embed::Cursor cursor_ = embed::Cursor::kDefault;
  raw_ptr<DashiInputMethod> input_method_ = nullptr;
  embed::TextInput text_input_;
  PlatformWindowState state_ = PlatformWindowState::kNormal;
  // Mouse buttons held, as event flags.
  int buttons_ = 0;
  // What the host scrolled that a whole-pixel wheel event hasn't carried
  // yet, in logical pixels: a touchpad moves in fractions.
  gfx::Vector2dF scroll_rest_;
  // When the host last painted a new frame, and its display's refresh: viz
  // paces its BeginFrames to them. Null until the host says.
  base::TimeTicks shown_at_;
  base::TimeDelta refresh_interval_;
  // Frames since `stats_since_`, for the log.
  int frames_shown_ = 0;
  int frames_dropped_ = 0;
  base::TimeTicks stats_since_;
  base::flat_map<uint32_t, base::TimeTicks> committed_at_;
  base::TimeTicks last_commit_;
  base::TimeDelta held_;
  base::TimeDelta held_max_;
  base::TimeDelta commit_gaps_;
  std::unique_ptr<EmbedLink> link_;
  std::unique_ptr<FrameSender> frames_;
  base::WeakPtrFactory<DashiWindow> weak_factory_{this};
};

}  // namespace ui

#endif  // UI_OZONE_PLATFORM_DASHI_HOST_DASHI_WINDOW_H_
