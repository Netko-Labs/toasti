// Copyright 2026 Netko Labs. MIT License (dashi-browser's LICENSE).

#include "ui/ozone/platform/dashi/gpu/dashi_surface_factory.h"

#include <utility>

#include "base/memory/scoped_refptr.h"
#include "ui/gfx/linux/drm_util_linux.h"
#include "ui/gfx/linux/gbm_device.h"
#include "ui/gfx/linux/native_pixmap_dmabuf.h"
#include "ui/gl/gl_bindings.h"
#include "ui/gl/gl_display.h"
#include "ui/gl/gl_implementation.h"
#include "ui/gl/gl_surface_egl.h"
#include "ui/gl/presenter.h"
#include "ui/ozone/common/egl_util.h"
#include "ui/ozone/common/gl_ozone_egl.h"
#include "ui/ozone/common/native_pixmap_egl_binding.h"
#include "ui/ozone/platform/dashi/gpu/dashi_buffer_manager_gpu.h"
#include "ui/ozone/platform/dashi/gpu/dashi_canvas.h"
#include "ui/ozone/platform/dashi/gpu/gbm_pixmap_dashi.h"
#include "ui/ozone/public/surface_ozone_canvas.h"
#include "ui/ozone/platform/dashi/gpu/gbm_surfaceless_dashi.h"
#include "ui/ozone/public/native_pixmap_usage_utils.h"

namespace ui {

namespace {

class GLOzoneEGLDashi : public GLOzoneEGL {
 public:
  explicit GLOzoneEGLDashi(DashiBufferManagerGpu* buffer_manager)
      : buffer_manager_(buffer_manager) {}
  GLOzoneEGLDashi(const GLOzoneEGLDashi&) = delete;
  GLOzoneEGLDashi& operator=(const GLOzoneEGLDashi&) = delete;
  ~GLOzoneEGLDashi() override = default;

  bool CanImportNativePixmap(viz::SharedImageFormat format) override {
    return gl::GLSurfaceEGL::GetGLDisplayEGL()
               ->ext->b_EGL_EXT_image_dma_buf_import &&
           NativePixmapEGLBinding::IsSharedImageFormatSupported(format);
  }

  std::unique_ptr<NativePixmapGLBinding> ImportNativePixmap(
      scoped_refptr<gfx::NativePixmap> pixmap,
      viz::SharedImageFormat format,
      std::optional<int> plane_index,
      gfx::Size size,
      const gfx::ColorSpace& color_space,
      GLenum target,
      GLuint texture_id) override {
    return NativePixmapEGLBinding::Create(pixmap, format, plane_index, size,
                                          color_space, target, texture_id);
  }

  // Every view is surfaceless: frames go out as buffers.
  scoped_refptr<gl::GLSurface> CreateViewGLSurface(
      gl::GLDisplay* display,
      gfx::AcceleratedWidget widget) override {
    return nullptr;
  }

  scoped_refptr<gl::Presenter> CreateSurfacelessViewGLSurface(
      gl::GLDisplay* display,
      gfx::AcceleratedWidget widget) override {
    if (gl::IsSoftwareGLImplementation(gl::GetGLImplementationParts()) ||
        !buffer_manager_->GetGbmDevice()) {
      return nullptr;
    }
    return base::MakeRefCounted<GbmSurfacelessDashi>(buffer_manager_, widget);
  }

  scoped_refptr<gl::GLSurface> CreateOffscreenGLSurface(
      gl::GLDisplay* display,
      const gfx::Size& size) override {
    auto* egl = display->GetAs<gl::GLDisplayEGL>();
    if (egl->IsEGLSurfacelessContextSupported() && size.IsEmpty()) {
      return gl::InitializeGLSurface(
          new gl::SurfacelessEGL(egl, size));
    }
    return gl::InitializeGLSurface(
        new gl::PbufferGLSurfaceEGL(egl, size));
  }

 protected:
  gl::EGLDisplayPlatform GetNativeDisplay() override {
    gl::EGLDisplayPlatform gbm = buffer_manager_->GetNativeDisplay();
    if (gbm.Valid() && gl::g_driver_egl.client_ext.b_EGL_EXT_platform_base &&
        gl::g_driver_egl.client_ext.b_EGL_KHR_platform_gbm) {
      return gbm;
    }
    if (gl::g_driver_egl.client_ext.b_EGL_MESA_platform_surfaceless) {
      return gl::EGLDisplayPlatform(EGL_DEFAULT_DISPLAY,
                                    EGL_PLATFORM_SURFACELESS_MESA);
    }
    return gl::EGLDisplayPlatform(EGL_DEFAULT_DISPLAY);
  }

  bool LoadGLES2Bindings(const gl::GLImplementationParts& impl) override {
    return LoadDefaultEGLGLES2Bindings(impl);
  }

 private:
  const raw_ptr<DashiBufferManagerGpu> buffer_manager_;
};

}  // namespace

DashiSurfaceFactory::DashiSurfaceFactory(DashiBufferManagerGpu* buffer_manager)
    : buffer_manager_(buffer_manager),
      egl_(std::make_unique<GLOzoneEGLDashi>(buffer_manager)) {}

DashiSurfaceFactory::~DashiSurfaceFactory() = default;

std::unique_ptr<SurfaceOzoneCanvas> DashiSurfaceFactory::CreateCanvasForWidget(
    gfx::AcceleratedWidget widget) {
  return CreateDashiCanvas(widget, buffer_manager_);
}

bool DashiSurfaceFactory::SupportsNativePixmaps() const {
  return buffer_manager_->GetGbmDevice() &&
         !gl::IsSoftwareGLImplementation(gl::GetGLImplementationParts());
}

std::vector<gl::GLImplementationParts>
DashiSurfaceFactory::GetAllowedGLImplementations() {
  return {gl::GLImplementationParts(gl::ANGLEImplementation::kOpenGL),
          gl::GLImplementationParts(gl::ANGLEImplementation::kOpenGLES),
          gl::GLImplementationParts(gl::ANGLEImplementation::kVulkan)};
}

GLOzone* DashiSurfaceFactory::GetGLOzone(
    const gl::GLImplementationParts& implementation) {
  switch (implementation.gl) {
    case gl::kGLImplementationEGLGLES2:
    case gl::kGLImplementationEGLANGLE:
      return egl_.get();
    default:
      return nullptr;
  }
}

scoped_refptr<gfx::NativePixmap> DashiSurfaceFactory::CreateNativePixmap(
    gfx::AcceleratedWidget widget,
    gpu::VulkanDeviceQueue* device_queue,
    gfx::Size size,
    viz::SharedImageFormat format,
    gfx::BufferUsage usage,
    std::optional<gfx::Size> framebuffer_size) {
  if (framebuffer_size &&
      !gfx::Rect(size).Contains(gfx::Rect(*framebuffer_size))) {
    return nullptr;
  }
  GbmDevice* device = buffer_manager_->GetGbmDevice();
  if (!device || !device->CanCreateBufferForFormat(
                     GetFourCCFormatFromSharedImageFormat(format))) {
    return nullptr;
  }
  auto pixmap = base::MakeRefCounted<GbmPixmapDashi>(buffer_manager_);
  if (!pixmap->InitializeBuffer(size, format,
                                BufferUsageToNativePixmapUsage(usage))) {
    return nullptr;
  }
  return pixmap;
}

scoped_refptr<gfx::NativePixmap>
DashiSurfaceFactory::CreateNativePixmapFromHandle(
    gfx::AcceleratedWidget widget,
    gfx::Size size,
    viz::SharedImageFormat format,
    gfx::NativePixmapHandle handle) {
  // An import only needs GBM to take the planes, as on the DRM platform:
  // GBM can import formats it won't make for scanout and texturing, such as
  // VA-API's NV12 video frames.
  if (!buffer_manager_->GetGbmDevice()) {
    return nullptr;
  }
  // Video frames (VA-API's NV12) are only sampled by viz, never shown: EGL
  // imports their planes as they are. Mesa's GBM refuses to import NV12.
  if (format.is_multi_plane()) {
    return base::MakeRefCounted<gfx::NativePixmapDmaBuf>(size, format,
                                                         std::move(handle));
  }
  auto pixmap = base::MakeRefCounted<GbmPixmapDashi>(buffer_manager_);
  if (!pixmap->InitializeBufferFromHandle(size, format, std::move(handle))) {
    LOG(ERROR) << "dashi: can't import a " << size.ToString() << " "
               << format.ToString() << " buffer";
    return nullptr;
  }
  return pixmap;
}

bool DashiSurfaceFactory::IsFormatSupportedForTexturing(
    viz::SharedImageFormat format) const {
  GbmDevice* device = buffer_manager_->GetGbmDevice();
  return device && device->CanCreateBufferForFormat(
                       GetFourCCFormatFromSharedImageFormat(format));
}

}  // namespace ui
