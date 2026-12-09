// Copyright 2026 Netko Labs. MIT License (dashi-browser's LICENSE).

#ifndef UI_OZONE_PLATFORM_DASHI_HOST_DASHI_BUFFER_MANAGER_HOST_H_
#define UI_OZONE_PLATFORM_DASHI_HOST_DASHI_BUFFER_MANAGER_HOST_H_

#include <cstdint>

#include "base/containers/flat_map.h"
#include "base/containers/flat_set.h"
#include "base/containers/span.h"
#include "base/memory/raw_ptr.h"
#include "base/threading/thread_checker.h"
#include "mojo/public/cpp/bindings/pending_remote.h"
#include "mojo/public/cpp/bindings/receiver.h"
#include "mojo/public/cpp/bindings/remote.h"
#include "ui/gfx/native_ui_types.h"
#include "ui/gfx/presentation_feedback.h"
#include "ui/ozone/platform/dashi/host/dashi_buffer.h"
#include "ui/ozone/platform/dashi/mojom/dashi_buffer_manager.mojom.h"

namespace ui {

class DashiWindowManager;

// The browser process's end of the GPU process's buffers: keeps the dmabufs
// viz draws into, hands each committed frame to its window, and tells viz
// when a frame was taken. Lives on the UI thread.
class DashiBufferManagerHost : public ozone::mojom::DashiBufferManagerHost {
 public:
  explicit DashiBufferManagerHost(DashiWindowManager* window_manager);
  DashiBufferManagerHost(const DashiBufferManagerHost&) = delete;
  DashiBufferManagerHost& operator=(const DashiBufferManagerHost&) = delete;
  ~DashiBufferManagerHost() override;

  // A new GPU process: binds this end, and keeps that one's.
  mojo::PendingRemote<ozone::mojom::DashiBufferManagerHost> BindInterface();
  void SetGpu(mojo::Remote<ozone::mojom::DashiBufferManagerGpu> gpu);
  void OnChannelDestroyed();

  // From a window: frame `frame_id` of `widget` was taken by its host, and
  // when (a failed `feedback` when it was dropped).
  void OnFrameTaken(gfx::AcceleratedWidget widget,
                    uint32_t frame_id,
                    const gfx::PresentationFeedback& feedback);

  // From a window's Metal host: buffers of `fourcc` can be shown with these
  // modifiers. Every host on this machine imports with the same GPU, so the
  // lists add up across windows and outlive a GPU process.
  void AddModifiers(uint32_t fourcc, base::span<const uint64_t> modifiers);

  // ozone::mojom::DashiBufferManagerHost:
  void CreateDmabufBuffer(mojo::PlatformHandle dmabuf_fd,
                          const gfx::Size& size,
                          uint32_t stride,
                          uint32_t offset,
                          uint64_t modifier,
                          uint32_t fourcc,
                          uint32_t buffer_id) override;
  void DestroyBuffer(uint32_t buffer_id) override;
  void CommitFrame(gfx::AcceleratedWidget widget,
                   uint32_t frame_id,
                   uint32_t buffer_id) override;

 private:
  void Reset();

  const raw_ptr<DashiWindowManager> window_manager_;
  base::flat_map<uint32_t, DashiBuffer> buffers_;
  base::flat_map<uint32_t, base::flat_set<uint64_t>> modifiers_;
  mojo::Receiver<ozone::mojom::DashiBufferManagerHost> receiver_{this};
  mojo::Remote<ozone::mojom::DashiBufferManagerGpu> gpu_;
  THREAD_CHECKER(thread_checker_);
};

}  // namespace ui

#endif  // UI_OZONE_PLATFORM_DASHI_HOST_DASHI_BUFFER_MANAGER_HOST_H_
