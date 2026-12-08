// Copyright 2026 Netko Labs. MIT License (dashi-browser's LICENSE).

#include "ui/ozone/platform/dashi/gpu/gbm_surfaceless_dashi.h"

#include <utility>

#include "base/functional/bind.h"
#include "base/logging.h"
#include "base/task/thread_pool.h"
#include "base/trace_event/trace_event.h"
#include "ui/gfx/gpu_fence.h"
#include "ui/gfx/overlay_plane_data.h"
#include "ui/gfx/presentation_feedback.h"
#include "ui/gfx/swap_result.h"
#include "ui/gl/gl_bindings.h"

namespace ui {

namespace {

void WaitForFences(std::vector<gfx::GpuFenceHandle> fences) {
  for (auto& handle : fences) {
    gfx::GpuFence(std::move(handle)).Wait();
  }
}

}  // namespace

GbmSurfacelessDashi::PendingFrame::PendingFrame(uint32_t frame_id)
    : frame_id(frame_id) {}

GbmSurfacelessDashi::PendingFrame::~PendingFrame() = default;

GbmSurfacelessDashi::GbmSurfacelessDashi(DashiBufferManagerGpu* buffer_manager,
                                         gfx::AcceleratedWidget widget)
    : buffer_manager_(buffer_manager), widget_(widget) {
  buffer_manager_->RegisterSurface(widget_, this);
  unsubmitted_.push_back(std::make_unique<PendingFrame>(++next_frame_id_));
}

GbmSurfacelessDashi::~GbmSurfacelessDashi() {
  buffer_manager_->UnregisterSurface(widget_);
}

void GbmSurfacelessDashi::QueuePlane(uint32_t buffer_id,
                                     int z_order,
                                     gfx::GpuFenceHandle fence) {
  PendingFrame* frame = unsubmitted_.back().get();
  if (!fence.is_null()) {
    frame->fences.push_back(std::move(fence));
  }
  if (z_order == 0) {
    frame->buffer_id = buffer_id;
  }
}

bool GbmSurfacelessDashi::ScheduleOverlayPlane(
    gl::OverlayImage image,
    gfx::GpuFenceHandle gpu_fence,
    const gfx::OverlayPlaneData& overlay_plane_data) {
  PendingFrame* frame = unsubmitted_.back().get();
  if (!frame->scheduled) {
    return false;
  }
  // The host draws one rectangle: anything but the primary plane, and
  // planes without a buffer (solid colors), aren't for it. viz only makes
  // those when the overlay manager offers them, and ours offers none.
  if (!image || overlay_plane_data.z_order != 0) {
    LOG(ERROR) << "dashi: only a buffer on the primary plane can be shown";
    frame->scheduled = false;
    return false;
  }
  frame->scheduled = image->ScheduleOverlayPlane(
      widget_, overlay_plane_data,
      use_fences_ ? std::move(gpu_fence) : gfx::GpuFenceHandle());
  return frame->scheduled;
}

void GbmSurfacelessDashi::Present(SwapCompletionCallback completion_callback,
                                  PresentationCallback presentation_callback,
                                  gfx::FrameData data) {
  TRACE_EVENT0("gpu", "GbmSurfacelessDashi::Present");
  if (failed_) {
    std::move(completion_callback)
        .Run(gfx::SwapCompletionResult(gfx::SwapResult::SWAP_FAILED));
    std::move(presentation_callback).Run(gfx::PresentationFeedback::Failure());
    return;
  }

  PendingFrame* frame = unsubmitted_.back().get();
  frame->completion_callback = std::move(completion_callback);
  frame->presentation_callback = std::move(presentation_callback);
  unsubmitted_.push_back(std::make_unique<PendingFrame>(++next_frame_id_));

  // The Metal host samples the buffer as soon as it has it, so drawing must
  // be done before it goes. With fences, wait for them off this thread;
  // without, there's nothing to wait on but the whole GL queue.
  if (!frame->scheduled || frame->buffer_id == 0) {
    frame->ready = true;
    MaybeSubmitFrames();
    return;
  }
  if (frame->fences.empty()) {
    glFinish();
    frame->ready = true;
    MaybeSubmitFrames();
    return;
  }
  glFlush();
  base::ThreadPool::PostTaskAndReply(
      FROM_HERE,
      {base::MayBlock(), base::TaskShutdownBehavior::CONTINUE_ON_SHUTDOWN},
      base::BindOnce(&WaitForFences, std::move(frame->fences)),
      base::BindOnce(&GbmSurfacelessDashi::FenceRetired,
                     weak_factory_.GetWeakPtr(), frame->frame_id));
}

void GbmSurfacelessDashi::SetRelyOnImplicitSync() {
  use_fences_ = false;
}

bool GbmSurfacelessDashi::SupportsPlaneGpuFences() const {
  return true;
}

void GbmSurfacelessDashi::FenceRetired(uint32_t frame_id) {
  for (auto& frame : unsubmitted_) {
    if (frame->frame_id == frame_id) {
      frame->ready = true;
      break;
    }
  }
  MaybeSubmitFrames();
}

void GbmSurfacelessDashi::MaybeSubmitFrames() {
  while (!unsubmitted_.empty() && unsubmitted_.front()->ready) {
    std::unique_ptr<PendingFrame> frame = std::move(unsubmitted_.front());
    unsubmitted_.pop_front();

    if (!frame->scheduled || frame->buffer_id == 0) {
      failed_ = !frame->scheduled;
      std::move(frame->completion_callback)
          .Run(gfx::SwapCompletionResult(frame->scheduled
                                             ? gfx::SwapResult::SWAP_ACK
                                             : gfx::SwapResult::SWAP_FAILED));
      std::move(frame->presentation_callback)
          .Run(gfx::PresentationFeedback::Failure());
      if (failed_) {
        return;
      }
      continue;
    }

    buffer_manager_->CommitFrame(widget_, frame->frame_id, frame->buffer_id);
    submitted_.push_back(std::move(frame));
  }
}

void GbmSurfacelessDashi::OnSubmission(uint32_t frame_id,
                                       gfx::SwapResult result) {
  // A stale id: the browser process restarted the pipe.
  if (submitted_.empty() || submitted_.front()->frame_id != frame_id) {
    return;
  }
  std::unique_ptr<PendingFrame> frame = std::move(submitted_.front());
  submitted_.pop_front();
  std::move(frame->completion_callback).Run(gfx::SwapCompletionResult(result));
  presenting_.push_back(std::move(frame));
}

void GbmSurfacelessDashi::OnPresentation(
    uint32_t frame_id,
    const gfx::PresentationFeedback& feedback) {
  if (presenting_.empty() || presenting_.front()->frame_id != frame_id) {
    return;
  }
  std::move(presenting_.front()->presentation_callback).Run(feedback);
  presenting_.pop_front();
}

}  // namespace ui
