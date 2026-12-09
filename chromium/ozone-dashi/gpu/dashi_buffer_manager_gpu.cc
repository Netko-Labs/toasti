// Copyright 2026 Netko Labs. MIT License (dashi-browser's LICENSE).

#include "ui/ozone/platform/dashi/gpu/dashi_buffer_manager_gpu.h"

#include <fcntl.h>
#include <gbm.h>

#include <utility>

#include "base/functional/bind.h"
#include "base/logging.h"
#include "base/posix/eintr_wrapper.h"
#include "ui/gfx/linux/gbm_device.h"
#include "ui/gfx/linux/gbm_wrapper.h"
#include "ui/gl/gl_bindings.h"

namespace ui {

namespace {

// The most modifiers kept for a format; drivers report a few dozen at most.
constexpr size_t kMaxModifiers = 64;

}  // namespace

DashiBufferManagerGpu::DashiBufferManagerGpu(const base::FilePath& render_node)
    : render_node_fd_(HANDLE_EINTR(
          open(render_node.value().c_str(), O_RDWR | O_CLOEXEC))) {
  if (!render_node_fd_.is_valid()) {
    PLOG(ERROR) << "dashi: can't open the render node " << render_node;
  }
  // Ozone's GPU side is set up on the GPU main thread, which mojo calls go
  // through. Unit tests may not have one yet; Initialize takes it then.
  if (base::SingleThreadTaskRunner::HasCurrentDefault()) {
    gpu_thread_runner_ = base::SingleThreadTaskRunner::GetCurrentDefault();
  } else {
    DETACH_FROM_SEQUENCE(gpu_sequence_checker_);
  }
}

DashiBufferManagerGpu::~DashiBufferManagerGpu() = default;

void DashiBufferManagerGpu::Initialize(
    mojo::PendingRemote<ozone::mojom::DashiBufferManagerHost> remote_host) {
  DCHECK_CALLED_ON_VALID_SEQUENCE(gpu_sequence_checker_);
  if (!gpu_thread_runner_) {
    gpu_thread_runner_ = base::SingleThreadTaskRunner::GetCurrentDefault();
  }
  remote_host_.reset();
  remote_host_.Bind(std::move(remote_host));
  remote_host_.set_disconnect_handler(base::BindOnce(
      &DashiBufferManagerGpu::OnHostDisconnected, base::Unretained(this)));
  auto pending = std::move(pending_);
  for (auto& task : pending) {
    std::move(task).Run();
  }
}

void DashiBufferManagerGpu::OnHostDisconnected() {
  DCHECK_CALLED_ON_VALID_SEQUENCE(gpu_sequence_checker_);
  remote_host_.reset();
}

void DashiBufferManagerGpu::OnSubmission(gfx::AcceleratedWidget widget,
                                         uint32_t frame_id,
                                         gfx::SwapResult swap_result) {
  DCHECK_CALLED_ON_VALID_SEQUENCE(gpu_sequence_checker_);
  PostToSurface(widget, base::BindOnce(
                            [](uint32_t frame_id, gfx::SwapResult result,
                               DashiSurfaceGpu* surface) {
                              surface->OnSubmission(frame_id, result);
                            },
                            frame_id, swap_result));
}

void DashiBufferManagerGpu::OnPresentation(
    gfx::AcceleratedWidget widget,
    uint32_t frame_id,
    const gfx::PresentationFeedback& feedback) {
  DCHECK_CALLED_ON_VALID_SEQUENCE(gpu_sequence_checker_);
  PostToSurface(widget, base::BindOnce(
                            [](uint32_t frame_id,
                               const gfx::PresentationFeedback& feedback,
                               DashiSurfaceGpu* surface) {
                              surface->OnPresentation(frame_id, feedback);
                            },
                            frame_id, feedback));
}

void DashiBufferManagerGpu::PostToSurface(
    gfx::AcceleratedWidget widget,
    base::OnceCallback<void(DashiSurfaceGpu*)> task) {
  auto runner = surface_runners_.find(widget);
  if (runner == surface_runners_.end()) {
    return;
  }
  // The surface may be gone by the time the task runs; look it up there.
  runner->second->PostTask(
      FROM_HERE, base::BindOnce(
                     [](DashiBufferManagerGpu* self,
                        gfx::AcceleratedWidget widget,
                        base::OnceCallback<void(DashiSurfaceGpu*)> task) {
                       if (DashiSurfaceGpu* surface = self->GetSurface(widget)) {
                         std::move(task).Run(surface);
                       }
                     },
                     base::Unretained(this), widget, std::move(task)));
}

void DashiBufferManagerGpu::AddBinding(
    mojo::PendingReceiver<ozone::mojom::DashiBufferManagerGpu> receiver) {
  receivers_.Add(this, std::move(receiver));
}

GbmDevice* DashiBufferManagerGpu::GetGbmDevice() {
  if (!gl::GLSurfaceEGL::GetGLDisplayEGL() ||
      !gl::GLSurfaceEGL::GetGLDisplayEGL()
           ->ext->b_EGL_EXT_image_dma_buf_import) {
    return nullptr;
  }
  MaybeCreateGbmDevice();
  return gbm_device_.get();
}

gl::EGLDisplayPlatform DashiBufferManagerGpu::GetNativeDisplay() {
  MaybeCreateGbmDevice();
  return native_display_;
}

void DashiBufferManagerGpu::MaybeCreateGbmDevice() {
  if (gbm_device_ || gbm_failed_) {
    return;
  }
  gbm_device* device = render_node_fd_.is_valid()
                           ? gbm_create_device(render_node_fd_.get())
                           : nullptr;
  if (!device) {
    LOG(ERROR) << "dashi: no GBM device; pages can't be shown";
    gbm_failed_ = true;
    return;
  }
  native_display_ = gl::EGLDisplayPlatform(
      reinterpret_cast<EGLNativeDisplayType>(device), EGL_PLATFORM_GBM_KHR);
  gbm_device_ = WrapGbmDevice(device);
}

void DashiBufferManagerGpu::RegisterSurface(gfx::AcceleratedWidget widget,
                                            DashiSurfaceGpu* surface) {
  {
    base::AutoLock lock(lock_);
    surfaces_[widget] = surface;
  }
  RunOnGpuThread(base::BindOnce(
      &DashiBufferManagerGpu::SaveRunner, base::Unretained(this), widget,
      base::SingleThreadTaskRunner::GetCurrentDefault()));
}

void DashiBufferManagerGpu::UnregisterSurface(gfx::AcceleratedWidget widget) {
  {
    base::AutoLock lock(lock_);
    surfaces_.erase(widget);
  }
  RunOnGpuThread(base::BindOnce(&DashiBufferManagerGpu::ForgetRunner,
                                base::Unretained(this), widget));
}

DashiSurfaceGpu* DashiBufferManagerGpu::GetSurface(
    gfx::AcceleratedWidget widget) {
  base::AutoLock lock(lock_);
  auto it = surfaces_.find(widget);
  return it == surfaces_.end() ? nullptr : it->second.get();
}

void DashiBufferManagerGpu::SaveRunner(
    gfx::AcceleratedWidget widget,
    scoped_refptr<base::SingleThreadTaskRunner> runner) {
  DCHECK_CALLED_ON_VALID_SEQUENCE(gpu_sequence_checker_);
  surface_runners_[widget] = std::move(runner);
}

void DashiBufferManagerGpu::ForgetRunner(gfx::AcceleratedWidget widget) {
  DCHECK_CALLED_ON_VALID_SEQUENCE(gpu_sequence_checker_);
  surface_runners_.erase(widget);
}

void DashiBufferManagerGpu::SetModifiers(
    uint32_t fourcc,
    const std::vector<uint64_t>& modifiers) {
  DCHECK_CALLED_ON_VALID_SEQUENCE(gpu_sequence_checker_);
  // The browser process checked them; a list this long is a bug there.
  if (modifiers.size() > kMaxModifiers) {
    receivers_.ReportBadMessage("dashi: too many modifiers");
    return;
  }
  VLOG(1) << "dashi: " << modifiers.size() << " modifiers for " << fourcc;
  base::AutoLock lock(lock_);
  modifiers_[fourcc] = modifiers;
}

std::vector<uint64_t> DashiBufferManagerGpu::GetModifiers(uint32_t fourcc) {
  base::AutoLock lock(lock_);
  auto it = modifiers_.find(fourcc);
  return it == modifiers_.end() ? std::vector<uint64_t>() : it->second;
}

uint32_t DashiBufferManagerGpu::AllocateBufferId() {
  base::AutoLock lock(lock_);
  // 0 means "no buffer" on the browser side.
  if (++next_buffer_id_ == 0) {
    ++next_buffer_id_;
  }
  return next_buffer_id_;
}

void DashiBufferManagerGpu::CreateDmabufBuffer(base::ScopedFD fd,
                                               gfx::Size size,
                                               uint32_t stride,
                                               uint32_t offset,
                                               uint64_t modifier,
                                               uint32_t fourcc,
                                               uint32_t buffer_id) {
  RunOnGpuThread(base::BindOnce(
      [](DashiBufferManagerGpu* self, base::ScopedFD fd, gfx::Size size,
         uint32_t stride, uint32_t offset, uint64_t modifier, uint32_t fourcc,
         uint32_t buffer_id) {
        self->RunOrQueue(base::BindOnce(
            [](DashiBufferManagerGpu* self, base::ScopedFD fd, gfx::Size size,
               uint32_t stride, uint32_t offset, uint64_t modifier,
               uint32_t fourcc, uint32_t buffer_id) {
              self->remote_host_->CreateDmabufBuffer(
                  mojo::PlatformHandle(std::move(fd)), size, stride, offset,
                  modifier, fourcc, buffer_id);
            },
            base::Unretained(self), std::move(fd), size, stride, offset,
            modifier, fourcc, buffer_id));
      },
      base::Unretained(this), std::move(fd), size, stride, offset, modifier,
      fourcc, buffer_id));
}

void DashiBufferManagerGpu::DestroyBuffer(uint32_t buffer_id) {
  RunOnGpuThread(base::BindOnce(
      [](DashiBufferManagerGpu* self, uint32_t buffer_id) {
        self->RunOrQueue(base::BindOnce(
            [](DashiBufferManagerGpu* self, uint32_t buffer_id) {
              self->remote_host_->DestroyBuffer(buffer_id);
            },
            base::Unretained(self), buffer_id));
      },
      base::Unretained(this), buffer_id));
}

void DashiBufferManagerGpu::CommitFrame(gfx::AcceleratedWidget widget,
                                        uint32_t frame_id,
                                        uint32_t buffer_id) {
  RunOnGpuThread(base::BindOnce(
      [](DashiBufferManagerGpu* self, gfx::AcceleratedWidget widget,
         uint32_t frame_id, uint32_t buffer_id) {
        self->RunOrQueue(base::BindOnce(
            [](DashiBufferManagerGpu* self, gfx::AcceleratedWidget widget,
               uint32_t frame_id, uint32_t buffer_id) {
              self->remote_host_->CommitFrame(widget, frame_id, buffer_id);
            },
            base::Unretained(self), widget, frame_id, buffer_id));
      },
      base::Unretained(this), widget, frame_id, buffer_id));
}

void DashiBufferManagerGpu::RunOnGpuThread(base::OnceClosure task) {
  if (!gpu_thread_runner_ || gpu_thread_runner_->BelongsToCurrentThread()) {
    std::move(task).Run();
    return;
  }
  gpu_thread_runner_->PostTask(FROM_HERE, std::move(task));
}

void DashiBufferManagerGpu::RunOrQueue(base::OnceClosure task) {
  DCHECK_CALLED_ON_VALID_SEQUENCE(gpu_sequence_checker_);
  if (remote_host_.is_bound()) {
    std::move(task).Run();
  } else {
    pending_.push_back(std::move(task));
  }
}

}  // namespace ui
