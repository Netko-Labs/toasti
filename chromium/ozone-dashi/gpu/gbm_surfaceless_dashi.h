// Copyright 2026 Netko Labs. MIT License (dashi-browser's LICENSE).

#ifndef UI_OZONE_PLATFORM_DASHI_GPU_GBM_SURFACELESS_DASHI_H_
#define UI_OZONE_PLATFORM_DASHI_GPU_GBM_SURFACELESS_DASHI_H_

#include <memory>
#include <vector>

#include "base/containers/circular_deque.h"
#include "base/memory/raw_ptr.h"
#include "base/memory/weak_ptr.h"
#include "ui/gfx/gpu_fence_handle.h"
#include "ui/gfx/native_ui_types.h"
#include "ui/gl/presenter.h"
#include "ui/ozone/platform/dashi/gpu/dashi_buffer_manager_gpu.h"

namespace ui {

// viz's output for one widget. viz draws each frame into a GBM buffer and
// schedules it as the primary plane; Present waits for the drawing to
// finish and commits the buffer to the browser process, which sends it to
// the Metal host. There are no overlays: the host draws one rectangle.
class GbmSurfacelessDashi : public gl::Presenter, public DashiSurfaceGpu {
 public:
  GbmSurfacelessDashi(DashiBufferManagerGpu* buffer_manager,
                      gfx::AcceleratedWidget widget);
  GbmSurfacelessDashi(const GbmSurfacelessDashi&) = delete;
  GbmSurfacelessDashi& operator=(const GbmSurfacelessDashi&) = delete;

  // From a pixmap this frame scheduled.
  void QueuePlane(uint32_t buffer_id, int z_order, gfx::GpuFenceHandle fence);

  // gl::Presenter:
  bool ScheduleOverlayPlane(
      gl::OverlayImage image,
      gfx::GpuFenceHandle gpu_fence,
      const gfx::OverlayPlaneData& overlay_plane_data) override;
  void Present(SwapCompletionCallback completion_callback,
               PresentationCallback presentation_callback,
               gfx::FrameData data) override;
  void SetRelyOnImplicitSync() override;
  bool SupportsPlaneGpuFences() const override;

  // DashiSurfaceGpu:
  void OnSubmission(uint32_t frame_id, gfx::SwapResult result) override;
  void OnPresentation(uint32_t frame_id,
                      const gfx::PresentationFeedback& feedback) override;

 private:
  struct PendingFrame {
    explicit PendingFrame(uint32_t frame_id);
    ~PendingFrame();

    uint32_t frame_id;
    bool ready = false;
    bool scheduled = true;
    // The primary plane's buffer, 0 if none was scheduled.
    uint32_t buffer_id = 0;
    std::vector<gfx::GpuFenceHandle> fences;
    SwapCompletionCallback completion_callback;
    PresentationCallback presentation_callback;
  };

  ~GbmSurfacelessDashi() override;

  void FenceRetired(uint32_t frame_id);
  void MaybeSubmitFrames();

  const raw_ptr<DashiBufferManagerGpu> buffer_manager_;
  const gfx::AcceleratedWidget widget_;
  uint32_t next_frame_id_ = 0;
  bool use_fences_ = true;
  bool failed_ = false;

  // Frames being drawn (the last is the one being scheduled now), then
  // frames waiting on the browser process, then frames waiting to be shown.
  base::circular_deque<std::unique_ptr<PendingFrame>> unsubmitted_;
  base::circular_deque<std::unique_ptr<PendingFrame>> submitted_;
  base::circular_deque<std::unique_ptr<PendingFrame>> presenting_;

  base::WeakPtrFactory<GbmSurfacelessDashi> weak_factory_{this};
};

}  // namespace ui

#endif  // UI_OZONE_PLATFORM_DASHI_GPU_GBM_SURFACELESS_DASHI_H_
