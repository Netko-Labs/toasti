// Copyright 2026 Netko Labs. MIT License (dashi-browser's LICENSE).

#ifndef UI_OZONE_PLATFORM_DASHI_GPU_GBM_PIXMAP_DASHI_H_
#define UI_OZONE_PLATFORM_DASHI_GPU_GBM_PIXMAP_DASHI_H_

#include <memory>

#include "base/memory/raw_ptr.h"
#include "components/viz/common/resources/shared_image_format.h"
#include "ui/gfx/linux/gbm_buffer.h"
#include "ui/gfx/native_pixmap.h"
#include "ui/gfx/native_ui_types.h"
#include "ui/ozone/public/native_pixmap_usage.h"

namespace ui {

class DashiBufferManagerGpu;

// A GBM buffer viz draws into. The first time it's scheduled for a widget,
// its dmabuf goes to the browser process, which hands it to the Metal host.
class GbmPixmapDashi : public gfx::NativePixmap {
 public:
  explicit GbmPixmapDashi(DashiBufferManagerGpu* buffer_manager);
  GbmPixmapDashi(const GbmPixmapDashi&) = delete;
  GbmPixmapDashi& operator=(const GbmPixmapDashi&) = delete;

  bool InitializeBuffer(gfx::Size size,
                        viz::SharedImageFormat format,
                        NativePixmapUsageSet usage);
  bool InitializeBufferFromHandle(gfx::Size size,
                                  viz::SharedImageFormat format,
                                  gfx::NativePixmapHandle handle);

  // gfx::NativePixmap:
  bool AreDmaBufFdsValid() const override;
  int GetDmaBufFd(size_t plane) const override;
  uint32_t GetDmaBufPitch(size_t plane) const override;
  size_t GetDmaBufOffset(size_t plane) const override;
  size_t GetDmaBufPlaneSize(size_t plane) const override;
  size_t GetNumberOfPlanes() const override;
  bool SupportsZeroCopyWebGPUImport() const override;
  uint64_t GetFormatModifier() const override;
  viz::SharedImageFormat GetSharedImageFormat() const override;
  gfx::Size GetBufferSize() const override;
  uint32_t GetUniqueId() const override;
  bool ScheduleOverlayPlane(gfx::AcceleratedWidget widget,
                            const gfx::OverlayPlaneData& overlay_plane_data,
                            gfx::GpuFenceHandle acquire_fence) override;
  gfx::NativePixmapHandle ExportHandle() const override;

 private:
  ~GbmPixmapDashi() override;

  // Sends the dmabuf to the browser process; false if it can't be shown.
  bool RegisterBuffer();

  std::unique_ptr<GbmBuffer> gbm_bo_;
  const raw_ptr<DashiBufferManagerGpu> buffer_manager_;
  const uint32_t buffer_id_;
  bool registered_ = false;
};

}  // namespace ui

#endif  // UI_OZONE_PLATFORM_DASHI_GPU_GBM_PIXMAP_DASHI_H_
