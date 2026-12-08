// Copyright 2026 Netko Labs. MIT License (dashi-browser's LICENSE).

#ifndef UI_OZONE_PLATFORM_DASHI_HOST_FRAME_SENDER_H_
#define UI_OZONE_PLATFORM_DASHI_HOST_FRAME_SENDER_H_

#include <cstdint>
#include <deque>

#include "base/containers/flat_set.h"
#include "base/functional/callback.h"
#include "base/memory/raw_ptr.h"

namespace ui {

class EmbedLink;
struct DashiBuffer;

// One window's frames on their way to the Metal host, and when viz hears
// that each was taken.
//
// viz reuses the buffer of frame N-1 once frame N is acknowledged. The host
// releases a buffer one paint after a newer one was painted (or at once,
// when a newer one replaced it before any paint). So frame N is
// acknowledged when the buffer of the frame before it comes back; the first
// frame, and every frame while no host is connected, at once.
class FrameSender {
 public:
  // (frame id, whether it reached a host)
  using AckCallback = base::RepeatingCallback<void(uint32_t, bool)>;

  FrameSender(EmbedLink* link, AckCallback ack);
  FrameSender(const FrameSender&) = delete;
  FrameSender& operator=(const FrameSender&) = delete;
  ~FrameSender();

  void Commit(uint32_t frame_id, const DashiBuffer& buffer);
  void OnRelease(uint64_t buffer_id);
  void OnHostConnected();
  void OnHostDisconnected();
  // The GPU process destroyed the buffer: the host forgets its import.
  void Retire(uint32_t buffer_id);

 private:
  struct Committed {
    uint32_t frame_id;
    uint32_t buffer_id;
    bool acked;
  };

  void Ack(Committed& frame, bool presented);
  void AckAll(bool presented);

  const raw_ptr<EmbedLink> link_;
  const AckCallback ack_;
  // Frames the host has, oldest first.
  std::deque<Committed> committed_;
  // Buffers whose dmabuf this connection has been sent.
  base::flat_set<uint32_t> sent_;
  uint64_t sequence_ = 0;
};

}  // namespace ui

#endif  // UI_OZONE_PLATFORM_DASHI_HOST_FRAME_SENDER_H_
