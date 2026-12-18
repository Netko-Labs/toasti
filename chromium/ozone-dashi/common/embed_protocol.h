// Copyright 2026 Netko Labs. MIT License (dashi-browser's LICENSE).

#ifndef UI_OZONE_PLATFORM_DASHI_COMMON_EMBED_PROTOCOL_H_
#define UI_OZONE_PLATFORM_DASHI_COMMON_EMBED_PROTOCOL_H_

#include <cstdint>
#include <optional>
#include <string>
#include <utility>
#include <variant>
#include <vector>

#include "base/containers/span.h"

// The embed protocol, version 1: what the browser (the producer) and the
// Metal host say over a window's socket. The specification is mirin's
// docs/metal.md, "Embedded surfaces (Linux)"; the host's side is
// crates/mirin-metal/src/embed/protocol.rs. A SOCK_SEQPACKET socket, one
// message per packet, little-endian, a u32 kind first and the fields after it
// in order, no padding. A frame's fd rides along as SCM_RIGHTS.
namespace ui::embed {

inline constexpr uint32_t kVersion = 1;

// The most bytes a message takes, ancillary data aside.
inline constexpr size_t kMaxMessage = 160;

// DRM fourccs the host draws.
inline constexpr uint32_t kArgb8888 = 0x34325241;  // 'AR24'
inline constexpr uint32_t kAbgr8888 = 0x34324241;  // 'AB24'

// Embed-only format: tightly packed premultiplied BGRA in shared memory.
inline constexpr uint32_t kShmBgra = 0x314d4853;  // 'SHM1'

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

// The pointer's shape over the page, as CSS names them (mirin's
// docs/metal.md, "Embedded surfaces"); the host shows it.
enum class Cursor : uint32_t {
  kDefault = 0,
  kPointer = 1,
  kText = 2,
  kCrosshair = 3,
  kGrab = 4,
  kGrabbing = 5,
  kNotAllowed = 6,
  kEwResize = 7,
  kNsResize = 8,
  kNeswResize = 9,
  kNwseResize = 10,
  kColResize = 11,
  kRowResize = 12,
  kVerticalText = 13,
  kContextMenu = 14,
  kCopy = 15,
  kAlias = 16,
};
std::vector<uint8_t> EncodeCursor(Cursor cursor);

// Whether what has the keyboard takes text, and where its caret is, in
// logical pixels from the window's top left. While it does, the host gives
// the page its input method: compositions come as `Compose`, text as
// `Commit`.
struct TextInput {
  bool enabled = false;
  float x = 0;
  float y = 0;
  float width = 0;
  float height = 0;
};
std::vector<uint8_t> EncodeTextInput(const TextInput& text_input);

// The desktop's selections, for the clipboard (host/dashi_clipboard.cc).
enum class Selection : uint32_t { kClipboard = 0, kPrimary = 1 };

// The bytes a clipboard read gives its MIME type.
inline constexpr size_t kMimeBytes = 128;

// The page copied: `selection` offered whole, in a file (a memfd) sent with
// it, of entries each a u32 length and a MIME type, then a u32 length and its
// bytes, from the file's start (EncodeClipboardData). `secret`: a clipboard
// history should not keep it (a password).
std::vector<uint8_t> EncodeClipboardOffer(Selection selection, bool secret);
// The page pastes: the host writes `selection`'s `mime` into the pipe whose
// writing end goes with it, and closes it (at once when there is none).
std::vector<uint8_t> EncodeClipboardRead(Selection selection,
                                         const std::string& mime);
// The host writes `selection`'s MIME types, one per line, into the pipe whose
// writing end goes with it.
std::vector<uint8_t> EncodeClipboardTypes(Selection selection);
// An offer's file: `entries` as EncodeClipboardOffer describes it.
std::vector<uint8_t> EncodeClipboardData(
    const std::vector<std::pair<std::string, base::span<const uint8_t>>>&
        entries);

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

enum class KeyAction : uint32_t { kDown = 0, kUp = 1, kRepeat = 2 };

// The bytes a key message gives its value.
inline constexpr size_t kKeyBytes = 24;

// A key, while the embed has the keyboard.
struct Key {
  KeyAction action = KeyAction::kDown;
  uint32_t code = 0;  // Linux evdev code; 0 when the host doesn't know it
  uint32_t modifiers = 0;
  // The W3C KeyboardEvent.key value: "a", "A", "Enter", "ArrowLeft".
  std::string key;
};

// The bytes a compose or commit message gives its text.
inline constexpr size_t kTextBytes = 48;

// An input method's composition (a dead key, a compose sequence, an IME's
// pre-edit) to show at the caret, not yet typed; `cursor` is where in it the
// caret is, in UTF-16 code units. Empty text ends it without typing it.
struct Compose {
  uint32_t cursor = 0;
  std::string text;
};

// Text an input method typed, in the composition's place if one is shown.
struct Commit {
  std::string text;
};

// The most modifiers one message carries.
inline constexpr size_t kModifiersPerMessage = 6;

// Buffers of `fourcc` can be shown with these DRM format modifiers, one
// plane each. Sent when the host connects, before configure, in as many
// messages as it takes: each adds to the list.
struct Modifiers {
  uint32_t fourcc = 0;
  std::vector<uint64_t> modifiers;
};

// The host keeps the desktop's selections for the page: `clipboard`, and
// `primary` (selected text, the middle button). Sent as it connects; an older
// host never does, and the page keeps its copies to itself.
struct Clipboard {
  bool clipboard = false;
  bool primary = false;
};

// What became of a selection: another program's (or the host's own) now, the
// page's offer published, or the page's offer refused (nothing to take it
// with: the page keeps it to itself).
enum class SelectionState : uint32_t { kAnothers = 0, kOurs = 1, kRefused = 2 };

struct SelectionChanged {
  Selection selection = Selection::kClipboard;
  SelectionState state = SelectionState::kAnothers;
};

using HostMessage = std::variant<Configure,
                                 Release,
                                 Pointer,
                                 Scroll,
                                 Focus,
                                 Presented,
                                 Key,
                                 Modifiers,
                                 Compose,
                                 Commit,
                                 Clipboard,
                                 SelectionChanged>;

// One packet from the host; nullopt for a malformed or unknown one.
std::optional<HostMessage> ParseHostMessage(base::span<const uint8_t> packet);

// For tests: the host's encoding.
std::vector<uint8_t> EncodeHostMessageForTest(const HostMessage& message);

}  // namespace ui::embed

#endif  // UI_OZONE_PLATFORM_DASHI_COMMON_EMBED_PROTOCOL_H_
