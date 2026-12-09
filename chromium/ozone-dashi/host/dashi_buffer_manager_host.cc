// Copyright 2026 Netko Labs. MIT License (dashi-browser's LICENSE).

#include "ui/ozone/platform/dashi/host/dashi_buffer_manager_host.h"

#include <drm_fourcc.h>

#include <vector>

#include "base/logging.h"
#include "base/time/time.h"
#include "mojo/public/cpp/bindings/message.h"
#include "ui/gfx/presentation_feedback.h"
#include "ui/gfx/swap_result.h"
#include "ui/ozone/platform/dashi/common/embed_protocol.h"
#include "ui/ozone/platform/dashi/host/dashi_window.h"
#include "ui/ozone/platform/dashi/host/dashi_window_manager.h"

namespace ui {

namespace {

// The most modifiers kept for a format (the GPU process takes as many).
constexpr size_t kMaxModifiers = 64;

}  // namespace

DashiBufferManagerHost::DashiBufferManagerHost(
    DashiWindowManager* window_manager)
    : window_manager_(window_manager) {}

DashiBufferManagerHost::~DashiBufferManagerHost() = default;

mojo::PendingRemote<ozone::mojom::DashiBufferManagerHost>
DashiBufferManagerHost::BindInterface() {
  DCHECK_CALLED_ON_VALID_THREAD(thread_checker_);
  Reset();
  return receiver_.BindNewPipeAndPassRemote();
}

void DashiBufferManagerHost::SetGpu(
    mojo::Remote<ozone::mojom::DashiBufferManagerGpu> gpu) {
  DCHECK_CALLED_ON_VALID_THREAD(thread_checker_);
  gpu_ = std::move(gpu);
  for (const auto& [fourcc, modifiers] : modifiers_) {
    gpu_->SetModifiers(fourcc, std::vector<uint64_t>(modifiers.begin(),
                                                     modifiers.end()));
  }
}

void DashiBufferManagerHost::AddModifiers(
    uint32_t fourcc,
    base::span<const uint64_t> modifiers) {
  DCHECK_CALLED_ON_VALID_THREAD(thread_checker_);
  // Only the formats the host draws, and a list a GPU process takes.
  if (fourcc != embed::kArgb8888 && fourcc != embed::kAbgr8888) {
    return;
  }
  base::flat_set<uint64_t>& known = modifiers_[fourcc];
  const size_t before = known.size();
  for (uint64_t modifier : modifiers) {
    if (modifier != DRM_FORMAT_MOD_INVALID && known.size() < kMaxModifiers) {
      known.insert(modifier);
    }
  }
  if (known.size() == before) {
    return;
  }
  LOG(INFO) << "dashi: the Metal host shows " << known.size()
            << " layouts of format " << fourcc;
  if (gpu_) {
    gpu_->SetModifiers(fourcc,
                       std::vector<uint64_t>(known.begin(), known.end()));
  }
}

void DashiBufferManagerHost::OnChannelDestroyed() {
  DCHECK_CALLED_ON_VALID_THREAD(thread_checker_);
  Reset();
}

void DashiBufferManagerHost::Reset() {
  for (const auto& [id, buffer] : buffers_) {
    for (const auto& [widget, window] : window_manager_->windows()) {
      window->RetireBuffer(id);
    }
  }
  buffers_.clear();
  receiver_.reset();
  gpu_.reset();
}

void DashiBufferManagerHost::OnFrameTaken(
    gfx::AcceleratedWidget widget,
    uint32_t frame_id,
    const gfx::PresentationFeedback& feedback) {
  DCHECK_CALLED_ON_VALID_THREAD(thread_checker_);
  if (!gpu_) {
    return;
  }
  gpu_->OnSubmission(widget, frame_id, gfx::SwapResult::SWAP_ACK);
  gpu_->OnPresentation(widget, frame_id, feedback);
}

void DashiBufferManagerHost::CreateDmabufBuffer(mojo::PlatformHandle dmabuf_fd,
                                                const gfx::Size& size,
                                                uint32_t stride,
                                                uint32_t offset,
                                                uint64_t modifier,
                                                uint32_t fourcc,
                                                uint32_t buffer_id) {
  DCHECK_CALLED_ON_VALID_THREAD(thread_checker_);
  base::ScopedFD fd = dmabuf_fd.TakeFD();
  if (!fd.is_valid() || size.IsEmpty() || buffer_id == 0 ||
      buffers_.contains(buffer_id) || modifier == DRM_FORMAT_MOD_INVALID ||
      static_cast<uint64_t>(stride) < static_cast<uint64_t>(size.width()) * 4) {
    receiver_.ReportBadMessage("dashi: a buffer that can't be shown");
    return;
  }
  if (fourcc != embed::kArgb8888 && fourcc != embed::kAbgr8888) {
    // Formats the host doesn't draw (video planes, say) stay in the GPU
    // process; viz never presents them on the primary plane.
    VLOG(1) << "dashi: buffer " << buffer_id << " has format " << fourcc
            << ", which the Metal host doesn't draw";
  }
  VLOG(1) << "dashi: buffer " << buffer_id << " " << size.ToString()
          << " modifier 0x" << std::hex << modifier;
  DashiBuffer buffer;
  buffer.id = buffer_id;
  buffer.fd = std::move(fd);
  buffer.size = size;
  buffer.stride = stride;
  buffer.offset = offset;
  buffer.modifier = modifier;
  buffer.fourcc = fourcc;
  buffers_.emplace(buffer_id, std::move(buffer));
}

void DashiBufferManagerHost::DestroyBuffer(uint32_t buffer_id) {
  DCHECK_CALLED_ON_VALID_THREAD(thread_checker_);
  if (!buffers_.erase(buffer_id)) {
    return;
  }
  for (const auto& [widget, window] : window_manager_->windows()) {
    window->RetireBuffer(buffer_id);
  }
}

void DashiBufferManagerHost::CommitFrame(gfx::AcceleratedWidget widget,
                                         uint32_t frame_id,
                                         uint32_t buffer_id) {
  DCHECK_CALLED_ON_VALID_THREAD(thread_checker_);
  DashiWindow* window = window_manager_->GetWindow(widget);
  auto buffer = buffers_.find(buffer_id);
  if (!window || buffer == buffers_.end()) {
    // A window that's gone, or a buffer never made: viz draws on.
    OnFrameTaken(widget, frame_id, gfx::PresentationFeedback::Failure());
    return;
  }
  window->CommitFrame(frame_id, buffer->second);
}

}  // namespace ui
