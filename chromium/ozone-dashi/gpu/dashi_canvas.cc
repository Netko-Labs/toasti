// Copyright 2026 Netko Labs. MIT License (dashi-browser's LICENSE).

#include "ui/ozone/platform/dashi/gpu/dashi_canvas.h"

#include <utility>

#include "base/functional/bind.h"
#include "base/logging.h"
#include "base/memory/read_only_shared_memory_region.h"
#include "base/numerics/checked_math.h"
#include "third_party/skia/include/core/SkSurface.h"
#include "ui/gfx/vsync_provider.h"
#include "ui/ozone/platform/dashi/common/embed_protocol.h"
#include "ui/ozone/platform/dashi/gpu/dashi_buffer_manager_gpu.h"
#include "ui/ozone/public/surface_ozone_canvas.h"

namespace ui {
namespace {

// One writable mapping in viz, a read-only handle in the host. The SkSurface
// must be destroyed before the mapping.
struct Buffer {
  uint32_t id;
  base::WritableSharedMemoryMapping mapping;
  sk_sp<SkSurface> surface;
};

class DashiCanvas final : public SurfaceOzoneCanvas, public DashiSurfaceGpu {
 public:
  DashiCanvas(gfx::AcceleratedWidget widget, DashiBufferManagerGpu* manager)
      : widget_(widget), manager_(manager) {
    manager_->RegisterSurface(widget_, this);
  }

  ~DashiCanvas() override {
    manager_->UnregisterSurface(widget_);
    Retire(back_);
    Retire(front_);
  }

  void ResizeCanvas(const gfx::Size& size, float scale) override {
    size_ = size;
  }

  SkCanvas* GetCanvas() override {
    CHECK(!swap_ack_);
    if (size_.IsEmpty() || size_.width() > 16384 || size_.height() > 16384 ||
        size_.Area64() > (128 * 1024 * 1024) / 4) {
      return nullptr;
    }
    const auto info = SkImageInfo::MakeN32Premul(size_.width(), size_.height());
    const size_t stride = info.minRowBytes();
    if (!back_ || back_->surface->imageInfo() != info) {
      Retire(back_);
      const size_t bytes = base::CheckMul(stride, size_.height()).ValueOrDie();
      auto memory = base::ReadOnlySharedMemoryRegion::Create(bytes);
      if (!memory.IsValid()) {
        LOG(ERROR) << "dashi: cannot allocate software frame";
        return nullptr;
      }
      auto surface =
          SkSurfaces::WrapPixels(info, memory.mapping.memory(), stride);
      if (!surface) {
        return nullptr;
      }
      auto handle =
          base::ReadOnlySharedMemoryRegion::TakeHandleForSerialization(
              std::move(memory.region))
              .PassPlatformHandle();
      uint32_t id = manager_->AllocateBufferId();
      manager_->CreateBuffer(std::move(handle.fd), size_, stride, 0, 0,
                             embed::kShmBgra, id);
      back_ = std::make_unique<Buffer>(id, std::move(memory.mapping),
                                       std::move(surface));
    }
    // Viz only repaints damage. Both surfaces wrap distinct mappings with
    // the same tight stride and size, so copy the pixels directly without
    // asking Skia to read back the previous frame.
    if (front_ && front_->surface->imageInfo() == info) {
      back_->mapping.GetMemoryAsSpan<uint8_t>().copy_from_nonoverlapping(
          front_->mapping.GetMemoryAsSpan<uint8_t>());
    }
    return back_->surface->getCanvas();
  }

  void PresentCanvas(const gfx::Rect& damage) override {
    painted_ = back_ != nullptr;
  }

  bool SupportsAsyncBufferSwap() const override { return true; }

  void OnSwapBuffers(SwapBuffersCallback callback,
                     gfx::FrameData data) override {
    CHECK(!swap_ack_);
    if (!std::exchange(painted_, false)) {
      base::SingleThreadTaskRunner::GetCurrentDefault()->PostTask(
          FROM_HERE, base::BindOnce(std::move(callback), size_));
      return;
    }
    swap_ack_ = std::move(callback);
    swap_size_ = size_;
    back_.swap(front_);
    manager_->CommitFrame(widget_, ++frame_id_, front_->id);
  }

  void OnSubmission(uint32_t id, gfx::SwapResult result) override {
    // With MaxFramesPending() == 1, this ACK makes the old front writable.
    if (id == frame_id_ && swap_ack_) {
      std::move(swap_ack_).Run(swap_size_);
    }
  }

  void OnPresentation(uint32_t, const gfx::PresentationFeedback&) override {}

  std::unique_ptr<gfx::VSyncProvider> CreateVSyncProvider() override {
    return nullptr;
  }

 private:
  void Retire(std::unique_ptr<Buffer>& buffer) {
    if (buffer) {
      manager_->DestroyBuffer(buffer->id);
      buffer.reset();
    }
  }

  const gfx::AcceleratedWidget widget_;
  const raw_ptr<DashiBufferManagerGpu> manager_;
  gfx::Size size_;
  gfx::Size swap_size_;
  SwapBuffersCallback swap_ack_;
  uint32_t frame_id_ = 0;
  bool painted_ = false;
  std::unique_ptr<Buffer> front_;
  std::unique_ptr<Buffer> back_;
};

}  // namespace

std::unique_ptr<SurfaceOzoneCanvas> CreateDashiCanvas(
    gfx::AcceleratedWidget widget,
    DashiBufferManagerGpu* manager) {
  return std::make_unique<DashiCanvas>(widget, manager);
}

}  // namespace ui
