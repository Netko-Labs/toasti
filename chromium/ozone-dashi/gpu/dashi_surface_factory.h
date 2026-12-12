// Copyright 2026 Netko Labs. MIT License (dashi-browser's LICENSE).

#ifndef UI_OZONE_PLATFORM_DASHI_GPU_DASHI_SURFACE_FACTORY_H_
#define UI_OZONE_PLATFORM_DASHI_GPU_DASHI_SURFACE_FACTORY_H_

#include <memory>
#include <optional>
#include <vector>

#include "base/memory/raw_ptr.h"
#include "ui/ozone/public/surface_factory_ozone.h"

namespace ui {

class DashiBufferManagerGpu;

// GL through ANGLE on a GBM display, drawing into GBM buffers that the
// Metal host shows. Software viz draws into shared memory instead.
class DashiSurfaceFactory : public SurfaceFactoryOzone {
 public:
  explicit DashiSurfaceFactory(DashiBufferManagerGpu* buffer_manager);
  DashiSurfaceFactory(const DashiSurfaceFactory&) = delete;
  DashiSurfaceFactory& operator=(const DashiSurfaceFactory&) = delete;
  ~DashiSurfaceFactory() override;

  bool SupportsNativePixmaps() const;

  // SurfaceFactoryOzone:
  std::unique_ptr<SurfaceOzoneCanvas> CreateCanvasForWidget(
      gfx::AcceleratedWidget widget) override;
  std::vector<gl::GLImplementationParts> GetAllowedGLImplementations() override;
  GLOzone* GetGLOzone(const gl::GLImplementationParts& implementation) override;
  scoped_refptr<gfx::NativePixmap> CreateNativePixmap(
      gfx::AcceleratedWidget widget,
      gpu::VulkanDeviceQueue* device_queue,
      gfx::Size size,
      viz::SharedImageFormat format,
      gfx::BufferUsage usage,
      std::optional<gfx::Size> framebuffer_size = std::nullopt) override;
  scoped_refptr<gfx::NativePixmap> CreateNativePixmapFromHandle(
      gfx::AcceleratedWidget widget,
      gfx::Size size,
      viz::SharedImageFormat format,
      gfx::NativePixmapHandle handle) override;
  bool IsFormatSupportedForTexturing(
      viz::SharedImageFormat format) const override;

 private:
  const raw_ptr<DashiBufferManagerGpu> buffer_manager_;
  std::unique_ptr<GLOzone> egl_;
};

}  // namespace ui

#endif  // UI_OZONE_PLATFORM_DASHI_GPU_DASHI_SURFACE_FACTORY_H_
