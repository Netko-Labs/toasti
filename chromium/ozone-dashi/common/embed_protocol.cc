// Copyright 2026 Netko Labs. MIT License (dashi-browser's LICENSE).

#include "ui/ozone/platform/dashi/common/embed_protocol.h"

#include <bit>
#include <cstring>
#include <string_view>

#include "base/memory/stack_allocated.h"
#include "base/numerics/byte_conversions.h"
#include "base/strings/string_util.h"

namespace ui::embed {

namespace {

enum Kind : uint32_t {
  kHello = 1,
  kFrame = 2,
  kRetire = 3,
  kCursor = 4,
  kTextInput = 5,
  kClipboardOffer = 6,
  kClipboardRead = 7,
  kClipboardTypes = 8,
  kConfigure = 16,
  kRelease = 17,
  kPointer = 18,
  kScroll = 19,
  kFocus = 20,
  kPresented = 21,
  kKey = 22,
  kModifiers = 23,
  kCompose = 24,
  kCommit = 25,
  kClipboard = 26,
  kSelection = 27,
};

class Writer {
 public:
  explicit Writer(uint32_t kind) { U32(kind); }
  Writer& U32(uint32_t value) {
    auto bytes = base::U32ToLittleEndian(value);
    out_.insert(out_.end(), bytes.begin(), bytes.end());
    return *this;
  }
  Writer& U64(uint64_t value) {
    auto bytes = base::U64ToLittleEndian(value);
    out_.insert(out_.end(), bytes.begin(), bytes.end());
    return *this;
  }
  Writer& F32(float value) { return U32(std::bit_cast<uint32_t>(value)); }
  std::vector<uint8_t> Take() { return std::move(out_); }

 private:
  std::vector<uint8_t> out_;
};

class Reader {
  STACK_ALLOCATED();

 public:
  explicit Reader(base::span<const uint8_t> bytes) : bytes_(bytes) {}
  std::optional<uint32_t> U32() {
    if (bytes_.size() < 4) {
      return std::nullopt;
    }
    uint32_t value = base::U32FromLittleEndian(bytes_.first<4>());
    bytes_ = bytes_.subspan(4u);
    return value;
  }
  std::optional<uint64_t> U64() {
    if (bytes_.size() < 8) {
      return std::nullopt;
    }
    uint64_t value = base::U64FromLittleEndian(bytes_.first<8>());
    bytes_ = bytes_.subspan(8u);
    return value;
  }
  // `size` bytes of UTF-8 padded with zeros, without the padding.
  std::optional<std::string> PaddedString(size_t size) {
    if (bytes_.size() < size) {
      return std::nullopt;
    }
    base::span<const uint8_t> field = bytes_.first(size);
    bytes_ = bytes_.subspan(size);
    size_t length = 0;
    while (length < field.size() && field[length] != 0) {
      ++length;
    }
    std::string value(field.begin(), field.begin() + length);
    if (!base::IsStringUTF8(value)) {
      return std::nullopt;
    }
    return value;
  }
  std::optional<float> F32() {
    auto bits = U32();
    if (!bits) {
      return std::nullopt;
    }
    return std::bit_cast<float>(*bits);
  }
  bool done() const { return bytes_.empty(); }

 private:
  base::span<const uint8_t> bytes_;
};

}  // namespace

std::vector<uint8_t> EncodeHello() {
  return Writer(kHello).U32(kVersion).Take();
}

std::vector<uint8_t> EncodeFrame(const Frame& frame) {
  return Writer(kFrame)
      .U64(frame.buffer)
      .U32(frame.width)
      .U32(frame.height)
      .U32(frame.fourcc)
      .U32(frame.stride)
      .U32(frame.offset)
      .U64(frame.modifier)
      .U64(frame.sequence)
      .Take();
}

std::vector<uint8_t> EncodeRetire(uint64_t buffer) {
  return Writer(kRetire).U64(buffer).Take();
}

std::vector<uint8_t> EncodeCursor(Cursor cursor) {
  return Writer(kCursor).U32(static_cast<uint32_t>(cursor)).Take();
}

std::vector<uint8_t> EncodeTextInput(const TextInput& text_input) {
  return Writer(kTextInput)
      .U32(text_input.enabled ? 1 : 0)
      .F32(text_input.x)
      .F32(text_input.y)
      .F32(text_input.width)
      .F32(text_input.height)
      .Take();
}

std::vector<uint8_t> EncodeClipboardOffer(Selection selection, bool secret) {
  return Writer(kClipboardOffer)
      .U32(static_cast<uint32_t>(selection))
      .U32(secret ? 1 : 0)
      .Take();
}

std::vector<uint8_t> EncodeClipboardRead(Selection selection,
                                         const std::string& mime) {
  std::vector<uint8_t> out =
      Writer(kClipboardRead).U32(static_cast<uint32_t>(selection)).Take();
  // A type longer than the field isn't one the host could name: cut, it
  // names none, and the page reads nothing. One that fills it needs no zero.
  std::string value = mime.size() <= kMimeBytes ? mime : std::string();
  out.insert(out.end(), value.begin(), value.end());
  out.resize(out.size() + kMimeBytes - value.size(), 0);
  return out;
}

std::vector<uint8_t> EncodeClipboardTypes(Selection selection) {
  return Writer(kClipboardTypes).U32(static_cast<uint32_t>(selection)).Take();
}

std::vector<uint8_t> EncodeClipboardData(
    const std::vector<std::pair<std::string, base::span<const uint8_t>>>&
        entries) {
  std::vector<uint8_t> out;
  for (const auto& [mime, data] : entries) {
    auto length = base::U32ToLittleEndian(static_cast<uint32_t>(mime.size()));
    out.insert(out.end(), length.begin(), length.end());
    out.insert(out.end(), mime.begin(), mime.end());
    length = base::U32ToLittleEndian(static_cast<uint32_t>(data.size()));
    out.insert(out.end(), length.begin(), length.end());
    out.insert(out.end(), data.begin(), data.end());
  }
  return out;
}

std::optional<HostMessage> ParseHostMessage(base::span<const uint8_t> packet) {
  Reader reader(packet);
  auto kind = reader.U32();
  if (!kind) {
    return std::nullopt;
  }
  std::optional<HostMessage> message;
  switch (*kind) {
    case kConfigure: {
      auto width = reader.U32();
      auto height = reader.U32();
      auto scale = reader.F32();
      if (width && height && scale) {
        message = Configure{*width, *height, *scale};
      }
      break;
    }
    case kRelease: {
      if (auto buffer = reader.U64()) {
        message = Release{*buffer};
      }
      break;
    }
    case kPointer: {
      auto action = reader.U32();
      auto button = reader.U32();
      auto x = reader.F32();
      auto y = reader.F32();
      auto modifiers = reader.U32();
      auto clicks = reader.U32();
      if (action && *action <= 3 && button && x && y && modifiers && clicks) {
        message = Pointer{static_cast<PointerAction>(*action),
                          *button,
                          *x,
                          *y,
                          *modifiers,
                          *clicks};
      }
      break;
    }
    case kScroll: {
      auto x = reader.F32();
      auto y = reader.F32();
      auto dx = reader.F32();
      auto dy = reader.F32();
      auto modifiers = reader.U32();
      if (x && y && dx && dy && modifiers) {
        message = Scroll{*x, *y, *dx, *dy, *modifiers};
      }
      break;
    }
    case kFocus: {
      if (auto focused = reader.U32()) {
        message = Focus{*focused != 0};
      }
      break;
    }
    case kPresented: {
      auto sequence = reader.U64();
      auto time_ns = reader.U64();
      auto interval_ns = reader.U32();
      if (sequence && time_ns && interval_ns) {
        message = Presented{*sequence, *time_ns, *interval_ns};
      }
      break;
    }
    case kClipboard: {
      if (auto flags = reader.U32()) {
        message = Clipboard{(*flags & 1) != 0, (*flags & 2) != 0};
      }
      break;
    }
    case kSelection: {
      auto selection = reader.U32();
      auto state = reader.U32();
      if (selection && *selection <= 1 && state && *state <= 2) {
        message = SelectionChanged{static_cast<Selection>(*selection),
                                   static_cast<SelectionState>(*state)};
      }
      break;
    }
    case kKey: {
      auto action = reader.U32();
      auto code = reader.U32();
      auto modifiers = reader.U32();
      auto key = reader.PaddedString(kKeyBytes);
      if (action && *action <= 2 && code && modifiers && key && !key->empty()) {
        message = Key{static_cast<KeyAction>(*action), *code, *modifiers,
                      std::move(*key)};
      }
      break;
    }
    case kModifiers: {
      auto fourcc = reader.U32();
      auto count = reader.U32();
      if (!fourcc || !count || *count > kModifiersPerMessage) {
        break;
      }
      Modifiers modifiers{*fourcc, {}};
      for (uint32_t i = 0; i < *count; ++i) {
        auto modifier = reader.U64();
        if (!modifier) {
          return std::nullopt;
        }
        modifiers.modifiers.push_back(*modifier);
      }
      message = std::move(modifiers);
      break;
    }
    case kCompose: {
      auto cursor = reader.U32();
      auto text = reader.PaddedString(kTextBytes);
      if (cursor && text) {
        message = Compose{*cursor, std::move(*text)};
      }
      break;
    }
    case kCommit: {
      auto text = reader.PaddedString(kTextBytes);
      if (text && !text->empty()) {
        message = Commit{std::move(*text)};
      }
      break;
    }
    default:
      return std::nullopt;
  }
  if (!message || !reader.done()) {
    return std::nullopt;
  }
  return message;
}

std::vector<uint8_t> EncodeHostMessageForTest(const HostMessage& message) {
  struct Visitor {
    std::vector<uint8_t> operator()(const Configure& m) {
      return Writer(kConfigure).U32(m.width).U32(m.height).F32(m.scale).Take();
    }
    std::vector<uint8_t> operator()(const Release& m) {
      return Writer(kRelease).U64(m.buffer).Take();
    }
    std::vector<uint8_t> operator()(const Pointer& m) {
      return Writer(kPointer)
          .U32(static_cast<uint32_t>(m.action))
          .U32(m.button)
          .F32(m.x)
          .F32(m.y)
          .U32(m.modifiers)
          .U32(m.clicks)
          .Take();
    }
    std::vector<uint8_t> operator()(const Scroll& m) {
      return Writer(kScroll)
          .F32(m.x)
          .F32(m.y)
          .F32(m.dx)
          .F32(m.dy)
          .U32(m.modifiers)
          .Take();
    }
    std::vector<uint8_t> operator()(const Focus& m) {
      return Writer(kFocus).U32(m.focused ? 1 : 0).Take();
    }
    std::vector<uint8_t> operator()(const Key& m) {
      std::vector<uint8_t> out = Writer(kKey)
                                     .U32(static_cast<uint32_t>(m.action))
                                     .U32(m.code)
                                     .U32(m.modifiers)
                                     .Take();
      std::string value = m.key.substr(0, kKeyBytes);
      out.insert(out.end(), value.begin(), value.end());
      out.resize(out.size() + kKeyBytes - value.size(), 0);
      return out;
    }
    std::vector<uint8_t> operator()(const Modifiers& m) {
      Writer writer(kModifiers);
      writer.U32(m.fourcc).U32(static_cast<uint32_t>(m.modifiers.size()));
      for (uint64_t modifier : m.modifiers) {
        writer.U64(modifier);
      }
      return writer.Take();
    }
    std::vector<uint8_t> operator()(const Compose& m) {
      std::vector<uint8_t> out = Writer(kCompose).U32(m.cursor).Take();
      Pad(out, m.text);
      return out;
    }
    std::vector<uint8_t> operator()(const Commit& m) {
      std::vector<uint8_t> out = Writer(kCommit).Take();
      Pad(out, m.text);
      return out;
    }
    static void Pad(std::vector<uint8_t>& out, const std::string& text) {
      std::string value = text.substr(0, kTextBytes);
      out.insert(out.end(), value.begin(), value.end());
      out.resize(out.size() + kTextBytes - value.size(), 0);
    }
    std::vector<uint8_t> operator()(const Clipboard& m) {
      return Writer(kClipboard)
          .U32((m.clipboard ? 1 : 0) | (m.primary ? 2 : 0))
          .Take();
    }
    std::vector<uint8_t> operator()(const SelectionChanged& m) {
      return Writer(kSelection)
          .U32(static_cast<uint32_t>(m.selection))
          .U32(static_cast<uint32_t>(m.state))
          .Take();
    }
    std::vector<uint8_t> operator()(const Presented& m) {
      return Writer(kPresented)
          .U64(m.sequence)
          .U64(m.time_ns)
          .U32(m.interval_ns)
          .Take();
    }
  };
  return std::visit(Visitor{}, message);
}

}  // namespace ui::embed
