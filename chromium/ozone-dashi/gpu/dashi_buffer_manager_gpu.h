// Copyright 2026 Netko Labs. MIT License (dashi-browser's LICENSE).

#ifndef UI_OZONE_PLATFORM_DASHI_GPU_DASHI_BUFFER_MANAGER_GPU_H_
#define UI_OZONE_PLATFORM_DASHI_GPU_DASHI_BUFFER_MANAGER_GPU_H_

#include <cstdint>
#include <memory>
#include <vector>

#include "base/containers/flat_map.h"
#include "base/files/file_path.h"
#include "base/files/scoped_file.h"
#include "base/functional/callback.h"
#include "base/memory/raw_ptr.h"
#include "base/memory/scoped_refptr.h"
#include "base/sequence_checker.h"
#include "base/synchronization/lock.h"
#include "base/task/single_thread_task_runner.h"
#include "mojo/public/cpp/bindings/receiver_set.h"
#include "mojo/public/cpp/bindings/remote.h"
#include "ui/gfx/geometry/size.h"
#include "ui/gfx/native_ui_types.h"
#include "ui/gfx/presentation_feedback.h"
#include "ui/gfx/swap_result.h"
#include "ui/gl/gl_surface_egl.h"
#include "ui/ozone/platform/dashi/mojom/dashi_buffer_manager.mojom.h"

namespace ui {

class GbmDevice;

// What the buffer manager calls back on a widget's surface, on the thread
// the surface was registered from.
class DashiSurfaceGpu {
 public:
  virtual ~DashiSurfaceGpu() = default;
  virtual void OnSubmission(uint32_t frame_id, gfx::SwapResult result) = 0;
  virtual void OnPresentation(uint32_t frame_id,
                              const gfx::PresentationFeedback& feedback) = 0;
};

// The GPU process's end: the GBM device viz draws with, and the pipe to the
// browser process that frames and buffers go through. Calls may come from
// any thread viz runs a surface on; mojo calls are made on the GPU main
// thread, queued until the browser process says hello.
class DashiBufferManagerGpu : public ozone::mojom::DashiBufferManagerGpu {
 public:
  // Opens `render_node` now, before the GPU sandbox closes.
  explicit DashiBufferManagerGpu(const base::FilePath& render_node);
  DashiBufferManagerGpu(const DashiBufferManagerGpu&) = delete;
  DashiBufferManagerGpu& operator=(const DashiBufferManagerGpu&) = delete;
  ~DashiBufferManagerGpu() override;

  // ozone::mojom::DashiBufferManagerGpu:
  void Initialize(mojo::PendingRemote<ozone::mojom::DashiBufferManagerHost>
                      remote_host) override;
  void OnSubmission(gfx::AcceleratedWidget widget,
                    uint32_t frame_id,
                    gfx::SwapResult swap_result) override;
  void OnPresentation(gfx::AcceleratedWidget widget,
                      uint32_t frame_id,
                      const gfx::PresentationFeedback& feedback) override;
  void SetModifiers(uint32_t fourcc,
                    const std::vector<uint64_t>& modifiers) override;

  void AddBinding(
      mojo::PendingReceiver<ozone::mojom::DashiBufferManagerGpu> receiver);

  // Null without a render node, or before EGL can import dmabufs.
  GbmDevice* GetGbmDevice();
  gl::EGLDisplayPlatform GetNativeDisplay();

  void RegisterSurface(gfx::AcceleratedWidget widget, DashiSurfaceGpu* surface);
  void UnregisterSurface(gfx::AcceleratedWidget widget);
  DashiSurfaceGpu* GetSurface(gfx::AcceleratedWidget widget);

  uint32_t AllocateBufferId();

  // Any thread. The modifiers the Metal host shows `fourcc` buffers with,
  // besides linear; empty until it says.
  std::vector<uint64_t> GetModifiers(uint32_t fourcc);

  // Any thread.
  void CreateDmabufBuffer(base::ScopedFD fd,
                          gfx::Size size,
                          uint32_t stride,
                          uint32_t offset,
                          uint64_t modifier,
                          uint32_t fourcc,
                          uint32_t buffer_id);
  void DestroyBuffer(uint32_t buffer_id);
  void CommitFrame(gfx::AcceleratedWidget widget,
                   uint32_t frame_id,
                   uint32_t buffer_id);

  scoped_refptr<base::SingleThreadTaskRunner> gpu_thread_runner() const {
    return gpu_thread_runner_;
  }

 private:
  void MaybeCreateGbmDevice();
  void RunOnGpuThread(base::OnceClosure task);
  void RunOrQueue(base::OnceClosure task);
  void OnHostDisconnected();
  void SaveRunner(gfx::AcceleratedWidget widget,
                  scoped_refptr<base::SingleThreadTaskRunner> runner);
  void ForgetRunner(gfx::AcceleratedWidget widget);
  // Runs `task` on the thread `widget`'s surface registered from.
  void PostToSurface(gfx::AcceleratedWidget widget,
                     base::OnceCallback<void(DashiSurfaceGpu*)> task);

  base::ScopedFD render_node_fd_;
  std::unique_ptr<GbmDevice> gbm_device_;
  gl::EGLDisplayPlatform native_display_;
  bool gbm_failed_ = false;

  scoped_refptr<base::SingleThreadTaskRunner> gpu_thread_runner_;
  mojo::Remote<ozone::mojom::DashiBufferManagerHost> remote_host_;
  mojo::ReceiverSet<ozone::mojom::DashiBufferManagerGpu> receivers_;
  std::vector<base::OnceClosure> pending_;
  // On the GPU thread: where each widget's surface lives.
  base::flat_map<gfx::AcceleratedWidget,
                 scoped_refptr<base::SingleThreadTaskRunner>>
      surface_runners_;

  base::Lock lock_;
  base::flat_map<gfx::AcceleratedWidget, raw_ptr<DashiSurfaceGpu>> surfaces_
      GUARDED_BY(lock_);
  uint32_t next_buffer_id_ GUARDED_BY(lock_) = 0;
  base::flat_map<uint32_t, std::vector<uint64_t>> modifiers_ GUARDED_BY(lock_);

  SEQUENCE_CHECKER(gpu_sequence_checker_);
};

}  // namespace ui

#endif  // UI_OZONE_PLATFORM_DASHI_GPU_DASHI_BUFFER_MANAGER_GPU_H_
