// Copyright 2026 Netko Labs. MIT License (dashi-browser's LICENSE).

#include "ui/ozone/platform/dashi/host/frame_sender.h"

#include <algorithm>

#include "ui/ozone/platform/dashi/common/embed_protocol.h"
#include "ui/ozone/platform/dashi/host/dashi_buffer.h"
#include "ui/ozone/platform/dashi/host/embed_link.h"

namespace ui {

FrameSender::FrameSender(EmbedLink* link, AckCallback ack)
    : link_(link), ack_(std::move(ack)) {}

FrameSender::~FrameSender() = default;

void FrameSender::Commit(uint32_t frame_id, const DashiBuffer& buffer) {
  if (!link_->is_connected()) {
    ack_.Run(frame_id, /*presented=*/false);
    return;
  }
  embed::Frame frame;
  frame.buffer = buffer.id;
  frame.width = static_cast<uint32_t>(buffer.size.width());
  frame.height = static_cast<uint32_t>(buffer.size.height());
  frame.fourcc = buffer.fourcc;
  frame.stride = buffer.stride;
  frame.offset = buffer.offset;
  frame.modifier = buffer.modifier;
  frame.sequence = ++sequence_;
  const bool first_time = !sent_.contains(buffer.id);
  if (!link_->Send(embed::EncodeFrame(frame),
                   first_time ? buffer.fd.get() : -1)) {
    // Not taken (the host is gone or too busy): viz may draw on.
    ack_.Run(frame_id, /*presented=*/false);
    return;
  }
  if (first_time) {
    sent_.insert(buffer.id);
  }
  committed_.push_back({frame_id, buffer.id, /*acked=*/false});
  if (committed_.size() == 1) {
    Ack(committed_.back(), /*presented=*/true);
  }
}

void FrameSender::OnRelease(uint64_t buffer_id) {
  auto it = std::ranges::find_if(committed_, [&](const Committed& frame) {
    return frame.buffer_id == buffer_id;
  });
  if (it == committed_.end()) {
    return;
  }
  // Frames before the released one were released earlier, or replaced
  // without a paint: their successors are taken too.
  auto next = std::next(it);
  for (auto frame = committed_.begin(); frame != next; ++frame) {
    if (std::next(frame) != committed_.end()) {
      Ack(*std::next(frame), /*presented=*/true);
    }
  }
  committed_.erase(committed_.begin(), next);
}

void FrameSender::OnHostConnected() {
  // A new host has imported nothing.
  sent_.clear();
}

void FrameSender::OnHostDisconnected() {
  AckAll(/*presented=*/false);
  committed_.clear();
  sent_.clear();
}

void FrameSender::Retire(uint32_t buffer_id) {
  if (sent_.erase(buffer_id)) {
    link_->Send(embed::EncodeRetire(buffer_id));
    // The GPU channel can be replaced without disconnecting Metal. Once
    // all its buffers are gone, no release from it should hold up the first
    // frame of the replacement (which can reuse the same ids).
    if (sent_.empty()) {
      AckAll(/*presented=*/false);
      committed_.clear();
    }
  }
}

void FrameSender::Ack(Committed& frame, bool presented) {
  if (frame.acked) {
    return;
  }
  frame.acked = true;
  ack_.Run(frame.frame_id, presented);
}

void FrameSender::AckAll(bool presented) {
  for (auto& frame : committed_) {
    Ack(frame, presented);
  }
}

}  // namespace ui
