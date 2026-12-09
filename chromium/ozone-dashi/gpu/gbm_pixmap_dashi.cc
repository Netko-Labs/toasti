// Copyright 2026 Netko Labs. MIT License (dashi-browser's LICENSE).

#include "ui/ozone/platform/dashi/gpu/gbm_pixmap_dashi.h"

#include <drm_fourcc.h>
#include <gbm.h>
#include <unistd.h>

#include <algorithm>
#include <utility>
#include <vector>

#include "base/logging.h"
#include "base/posix/eintr_wrapper.h"
#include "ui/gfx/linux/drm_util_linux.h"
#include "ui/gfx/linux/gbm_device.h"
#include "ui/gfx/linux/gbm_util.h"
#include "ui/gfx/native_pixmap_handle.h"
#include "ui/gfx/overlay_plane_data.h"
#include "ui/ozone/platform/dashi/gpu/dashi_buffer_manager_gpu.h"
#include "ui/ozone/platform/dashi/gpu/gbm_surfaceless_dashi.h"
#include "ui/ozone/public/native_pixmap_usage_utils.h"

namespace ui {

GbmPixmapDashi::GbmPixmapDashi(DashiBufferManagerGpu* buffer_manager)
    : buffer_manager_(buffer_manager),
      buffer_id_(buffer_manager->AllocateBufferId()) {}

GbmPixmapDashi::~GbmPixmapDashi() {
  if (registered_) {
    buffer_manager_->DestroyBuffer(buffer_id_);
  }
}

bool GbmPixmapDashi::InitializeBuffer(gfx::Size size,
                                      viz::SharedImageFormat format,
                                      NativePixmapUsageSet usage) {
  GbmDevice* device = buffer_manager_->GetGbmDevice();
  if (!device) {
    return false;
  }
  const uint32_t fourcc = GetFourCCFormatFromSharedImageFormat(format);
  const uint32_t flags = NativePixmapUsageToGbmFlags(usage);
  // The layouts the Metal host imports (it announces them when it
  // connects), which the GPU draws into and reads faster, and linear, which
  // every host can show. Buffers the CPU maps stay linear.
  std::vector<uint64_t> modifiers;
  if (!(flags & GBM_BO_USE_LINEAR)) {
    modifiers = buffer_manager_->GetModifiers(fourcc);
  }
  if (!modifiers.empty()) {
    if (!std::ranges::contains(modifiers, DRM_FORMAT_MOD_LINEAR)) {
      modifiers.push_back(DRM_FORMAT_MOD_LINEAR);
    }
    gbm_bo_ = device->CreateBufferWithModifiers(fourcc, size, flags, modifiers);
    // The host shows one plane; a driver may give a layout more (a
    // compression plane) for the same modifier.
    if (gbm_bo_ && gbm_bo_->GetNumPlanes() != 1) {
      gbm_bo_.reset();
    }
  }
  if (!gbm_bo_) {
    gbm_bo_ = device->CreateBufferWithModifiers(fourcc, size, flags,
                                                {DRM_FORMAT_MOD_LINEAR});
  }
  if (!gbm_bo_) {
    LOG(ERROR) << "dashi: can't make a " << size.ToString() << " "
               << format.ToString() << " buffer";
    return false;
  }
  return true;
}

bool GbmPixmapDashi::InitializeBufferFromHandle(
    gfx::Size size,
    viz::SharedImageFormat format,
    gfx::NativePixmapHandle handle) {
  GbmDevice* device = buffer_manager_->GetGbmDevice();
  if (!device) {
    return false;
  }
  gbm_bo_ = device->CreateBufferFromHandle(
      GetFourCCFormatFromSharedImageFormat(format), size, std::move(handle));
  return !!gbm_bo_;
}

bool GbmPixmapDashi::AreDmaBufFdsValid() const {
  return gbm_bo_->AreFdsValid();
}

int GbmPixmapDashi::GetDmaBufFd(size_t plane) const {
  return gbm_bo_->GetPlaneFd(plane);
}

uint32_t GbmPixmapDashi::GetDmaBufPitch(size_t plane) const {
  return gbm_bo_->GetPlaneStride(plane);
}

size_t GbmPixmapDashi::GetDmaBufOffset(size_t plane) const {
  return gbm_bo_->GetPlaneOffset(plane);
}

size_t GbmPixmapDashi::GetDmaBufPlaneSize(size_t plane) const {
  return gbm_bo_->GetPlaneSize(plane);
}

size_t GbmPixmapDashi::GetNumberOfPlanes() const {
  return gbm_bo_->GetNumPlanes();
}

bool GbmPixmapDashi::SupportsZeroCopyWebGPUImport() const {
  return false;
}

uint64_t GbmPixmapDashi::GetFormatModifier() const {
  return gbm_bo_->GetFormatModifier();
}

viz::SharedImageFormat GbmPixmapDashi::GetSharedImageFormat() const {
  return gbm_bo_->GetSharedImageFormat();
}

gfx::Size GbmPixmapDashi::GetBufferSize() const {
  return gbm_bo_->GetSize();
}

uint32_t GbmPixmapDashi::GetUniqueId() const {
  return gbm_bo_->GetHandle();
}

bool GbmPixmapDashi::ScheduleOverlayPlane(
    gfx::AcceleratedWidget widget,
    const gfx::OverlayPlaneData& overlay_plane_data,
    gfx::GpuFenceHandle acquire_fence) {
  auto* surface =
      static_cast<GbmSurfacelessDashi*>(buffer_manager_->GetSurface(widget));
  if (!surface || (!registered_ && !RegisterBuffer())) {
    return false;
  }
  surface->QueuePlane(buffer_id_, overlay_plane_data.z_order,
                      std::move(acquire_fence));
  return true;
}

bool GbmPixmapDashi::RegisterBuffer() {
  // The host shows one plane of 32-bit RGB.
  if (gbm_bo_->GetNumPlanes() != 1) {
    LOG(ERROR) << "dashi: a buffer with " << gbm_bo_->GetNumPlanes()
               << " planes can't be shown";
    return false;
  }
  base::ScopedFD fd(HANDLE_EINTR(dup(gbm_bo_->GetPlaneFd(0))));
  if (!fd.is_valid()) {
    PLOG(ERROR) << "dashi: dup";
    return false;
  }
  buffer_manager_->CreateDmabufBuffer(
      std::move(fd), gbm_bo_->GetSize(), gbm_bo_->GetPlaneStride(0),
      gbm_bo_->GetPlaneOffset(0), gbm_bo_->GetFormatModifier(),
      gbm_bo_->GetFormat(), buffer_id_);
  registered_ = true;
  return true;
}

gfx::NativePixmapHandle GbmPixmapDashi::ExportHandle() const {
  return gbm_bo_->ExportHandle();
}

}  // namespace ui
