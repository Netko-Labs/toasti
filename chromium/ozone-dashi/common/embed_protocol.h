// Copyright 2026 Netko Labs. MIT License (dashi-browser's LICENSE).

#ifndef UI_OZONE_PLATFORM_DASHI_COMMON_EMBED_PROTOCOL_H_
#define UI_OZONE_PLATFORM_DASHI_COMMON_EMBED_PROTOCOL_H_

#include <cstdint>
#include <optional>
#include <variant>
#include <vector>

#include "base/containers/span.h"

// The embed protocol, version 1: what the browser (the producer) and the
// Metal host say over a window's socket. The specification is mirin's
// docs/metal.md, "Embedded surfaces (Linux)"; the host's side is
// crates/mirin-metal/src/embed/protocol.rs. A SOCK_SEQPACKET socket, one
// message per packet, little-endian, a u32 kind first and the fields after it
// in order, no padding. A frame's dmabuf rides along as SCM_RIGHTS.
namespace ui::embed {

inline constexpr uint32_t kVersion = 1;

// The most bytes a message takes, ancillary data aside.
inline constexpr size_t kMaxMessage = 64;

// DRM fourccs the host draws.
inline constexpr uint32_t kArgb8888 = 0x34325241;  // 'AR24'
inline constexpr uint32_t kAbgr8888 = 0x34324241;  // 'AB24'

// Modifier bits.
inline constexpr uint32_t kShift = 1;
inline constexpr uint32_t kControl = 2;
inline constexpr uint32_t kAlt = 4;
inline constexpr uint32_t kSuper = 8;

// What the producer sends.
struct Frame {
  uint64_t buffer = 0;
  uint32_t width = 0;
  uint32_t height = 0;
  uint32_t fourcc = 0;
  uint32_t stride = 0;
  uint32_t offset = 0;
  uint64_t modifier = 0;
  uint64_t sequence = 0;
};

std::vector<uint8_t> EncodeHello();
std::vector<uint8_t> EncodeFrame(const Frame& frame);
std::vector<uint8_t> EncodeRetire(uint64_t buffer);

// What the host sends.
struct Configure {
  uint32_t width = 0;   // device pixels
  uint32_t height = 0;  // device pixels
  float scale = 1.f;    // device pixels per logical pixel
};

struct Release {
  uint64_t buffer = 0;
};

enum class PointerAction : uint32_t {
  kMove = 0,
  kDown = 1,
  kUp = 2,
  kLeave = 3
};

struct Pointer {
  PointerAction action = PointerAction::kMove;
  uint32_t button = 0;  // 1 left, 2 middle, 3 right; 0 for a move
  float x = 0;          // logical pixels from the top left
  float y = 0;
  uint32_t modifiers = 0;
  uint32_t clicks = 0;
};

struct Scroll {
  float x = 0;
  float y = 0;
  float dx = 0;  // logical pixels, positive right and down
  float dy = 0;
  uint32_t modifiers = 0;
};

struct Focus {
  bool focused = false;
};

// Frame `sequence` was first painted at `time_ns` (CLOCK_MONOTONIC, the
// clock base::TimeTicks reads on Linux), on a display that refreshes every
// `interval_ns` (0 when the host doesn't know).
struct Presented {
  uint64_t sequence = 0;
  uint64_t time_ns = 0;
  uint32_t interval_ns = 0;
};

using HostMessage =
    std::variant<Configure, Release, Pointer, Scroll, Focus, Presented>;

// One packet from the host; nullopt for a malformed or unknown one.
std::optional<HostMessage> ParseHostMessage(base::span<const uint8_t> packet);

// For tests: the host's encoding.
std::vector<uint8_t> EncodeHostMessageForTest(const HostMessage& message);

}  // namespace ui::embed

#endif  // UI_OZONE_PLATFORM_DASHI_COMMON_EMBED_PROTOCOL_H_
