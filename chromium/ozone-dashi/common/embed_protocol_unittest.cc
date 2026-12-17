// Copyright 2026 Netko Labs. MIT License (dashi-browser's LICENSE).

#include "ui/ozone/platform/dashi/common/embed_protocol.h"

#include <cstdint>
#include <optional>
#include <string>
#include <variant>
#include <vector>

#include "testing/gtest/include/gtest/gtest.h"

namespace ui::embed {
namespace {

TEST(EmbedProtocolTest, HelloIsKindThenVersion) {
  EXPECT_EQ(EncodeHello(), (std::vector<uint8_t>{1, 0, 0, 0, 1, 0, 0, 0}));
}

TEST(EmbedProtocolTest, FrameLayout) {
  Frame frame;
  frame.buffer = 0x0102030405060708;
  frame.width = 640;
  frame.height = 480;
  frame.fourcc = kArgb8888;
  frame.stride = 2560;
  frame.offset = 0;
  frame.modifier = 0;
  frame.sequence = 9;
  std::vector<uint8_t> packet = EncodeFrame(frame);
  ASSERT_EQ(packet.size(), 48u);
  EXPECT_EQ(packet[0], 2);
  // Little-endian buffer id right after the kind.
  EXPECT_EQ(packet[4], 0x08);
  EXPECT_EQ(packet[11], 0x01);
  // width = 640 = 0x280
  EXPECT_EQ(packet[12], 0x80);
  EXPECT_EQ(packet[13], 0x02);
  // sequence, last field
  EXPECT_EQ(packet[40], 9);
  EXPECT_LE(packet.size(), kMaxMessage);
}

TEST(EmbedProtocolTest, RetireLayout) {
  EXPECT_EQ(EncodeRetire(5),
            (std::vector<uint8_t>{3, 0, 0, 0, 5, 0, 0, 0, 0, 0, 0, 0}));
}

TEST(EmbedProtocolTest, CursorLayout) {
  EXPECT_EQ(EncodeCursor(Cursor::kText),
            (std::vector<uint8_t>{4, 0, 0, 0, 2, 0, 0, 0}));
}

TEST(EmbedProtocolTest, HostMessagesRoundTrip) {
  const HostMessage messages[] = {
      Configure{1280, 800, 1.5f},
      Release{77},
      Pointer{PointerAction::kDown, 1, 10.5f, 20.25f, kShift | kControl, 2},
      Scroll{1, 2, -3.5f, 40, kAlt},
      Focus{true},
      Presented{9, 123'456'789'000, 8'333'333},
      Key{KeyAction::kRepeat, 30, kShift, "A"},
      Modifiers{kArgb8888, {0, 0x0200000018fb0d01, 1, 2, 3, 4}},
      Modifiers{kAbgr8888, {}},
      Compose{1, "\xC2\xB4"},
      Compose{0, ""},
      Commit{"\xC3\xA9"},
  };
  for (const HostMessage& message : messages) {
    std::vector<uint8_t> packet = EncodeHostMessageForTest(message);
    ASSERT_LE(packet.size(), kMaxMessage);
    std::optional<HostMessage> parsed = ParseHostMessage(packet);
    ASSERT_TRUE(parsed);
    ASSERT_EQ(parsed->index(), message.index());
    EXPECT_EQ(EncodeHostMessageForTest(*parsed), packet);
  }
}

TEST(EmbedProtocolTest, RejectsShortTrailingAndUnknown) {
  std::vector<uint8_t> configure =
      EncodeHostMessageForTest(Configure{10, 10, 1});

  std::vector<uint8_t> short_packet(configure.begin(), configure.end() - 1);
  EXPECT_FALSE(ParseHostMessage(short_packet));

  std::vector<uint8_t> long_packet = configure;
  long_packet.push_back(0);
  EXPECT_FALSE(ParseHostMessage(long_packet));

  EXPECT_FALSE(ParseHostMessage(std::vector<uint8_t>{99, 0, 0, 0}));
  EXPECT_FALSE(ParseHostMessage(std::vector<uint8_t>{}));
  // A producer's message isn't a host's.
  EXPECT_FALSE(ParseHostMessage(EncodeHello()));
}

TEST(EmbedProtocolTest, PresentedLayout) {
  std::vector<uint8_t> packet =
      EncodeHostMessageForTest(Presented{2, 3, 8'333'333});
  ASSERT_EQ(packet.size(), 24u);
  EXPECT_EQ(packet[0], 21);
  EXPECT_EQ(packet[4], 2);
  EXPECT_EQ(packet[12], 3);
  auto parsed = ParseHostMessage(packet);
  ASSERT_TRUE(parsed);
  const auto& presented = std::get<Presented>(*parsed);
  EXPECT_EQ(presented.sequence, 2u);
  EXPECT_EQ(presented.time_ns, 3u);
  EXPECT_EQ(presented.interval_ns, 8'333'333u);
}

TEST(EmbedProtocolTest, KeyLayout) {
  std::vector<uint8_t> packet =
      EncodeHostMessageForTest(Key{KeyAction::kUp, 28, 0, "Enter"});
  ASSERT_EQ(packet.size(), 16u + kKeyBytes);
  EXPECT_EQ(packet[0], 22);
  EXPECT_EQ(packet[4], 1);
  EXPECT_EQ(packet[8], 28);
  EXPECT_EQ(packet[16], 'E');
  EXPECT_EQ(packet[21], 0);
  auto parsed = ParseHostMessage(packet);
  ASSERT_TRUE(parsed);
  EXPECT_EQ(std::get<Key>(*parsed).key, "Enter");
  EXPECT_EQ(std::get<Key>(*parsed).action, KeyAction::kUp);
}

TEST(EmbedProtocolTest, RejectsBadKeys) {
  std::vector<uint8_t> packet =
      EncodeHostMessageForTest(Key{KeyAction::kDown, 0, 0, "a"});
  std::vector<uint8_t> unknown_action = packet;
  unknown_action[4] = 3;
  EXPECT_FALSE(ParseHostMessage(unknown_action));
  std::vector<uint8_t> empty = packet;
  empty[16] = 0;
  EXPECT_FALSE(ParseHostMessage(empty));
  std::vector<uint8_t> not_utf8 = packet;
  not_utf8[16] = 0xff;
  EXPECT_FALSE(ParseHostMessage(not_utf8));
}

TEST(EmbedProtocolTest, ModifiersLayout) {
  std::vector<uint8_t> packet =
      EncodeHostMessageForTest(Modifiers{kArgb8888, {0x0200000018fb0d01}});
  ASSERT_EQ(packet.size(), 20u);
  EXPECT_EQ(packet[0], 23);
  EXPECT_EQ(packet[4], 0x41);  // 'A'
  EXPECT_EQ(packet[8], 1);
  EXPECT_EQ(packet[12], 0x01);
  EXPECT_EQ(packet[19], 0x02);
  auto parsed = ParseHostMessage(packet);
  ASSERT_TRUE(parsed);
  const auto& modifiers = std::get<Modifiers>(*parsed);
  EXPECT_EQ(modifiers.fourcc, kArgb8888);
  EXPECT_EQ(modifiers.modifiers,
            (std::vector<uint64_t>{0x0200000018fb0d01}));
}

TEST(EmbedProtocolTest, RejectsBadModifiers) {
  std::vector<uint8_t> packet =
      EncodeHostMessageForTest(Modifiers{kArgb8888, {1, 2}});
  // A count the packet doesn't hold.
  std::vector<uint8_t> more = packet;
  more[8] = 3;
  EXPECT_FALSE(ParseHostMessage(more));
  std::vector<uint8_t> fewer = packet;
  fewer[8] = 1;
  EXPECT_FALSE(ParseHostMessage(fewer));
  // More than a message carries.
  std::vector<uint8_t> too_many = EncodeHostMessageForTest(
      Modifiers{kArgb8888, {1, 2, 3, 4, 5, 6, 7}});
  EXPECT_FALSE(ParseHostMessage(too_many));
}

TEST(EmbedProtocolTest, RejectsUnknownPointerAction) {
  std::vector<uint8_t> packet =
      EncodeHostMessageForTest(Pointer{PointerAction::kLeave, 0, 0, 0, 0, 0});
  packet[4] = 4;
  EXPECT_FALSE(ParseHostMessage(packet));
}

TEST(EmbedProtocolTest, ComposeAndCommit) {
  // The host's compose: kind, cursor, then 48 bytes of UTF-8 and zeros.
  std::vector<uint8_t> packet = {24, 0, 0, 0, 1, 0, 0, 0, 0xC2, 0xB4};
  packet.resize(8 + kTextBytes, 0);
  ASSERT_LE(packet.size(), kMaxMessage);
  std::optional<HostMessage> compose = ParseHostMessage(packet);
  ASSERT_TRUE(compose);
  ASSERT_TRUE(std::holds_alternative<Compose>(*compose));
  EXPECT_EQ(std::get<Compose>(*compose).cursor, 1u);
  EXPECT_EQ(std::get<Compose>(*compose).text, "\xC2\xB4");
  // An empty commit means nothing: refused.
  std::vector<uint8_t> empty = {25, 0, 0, 0};
  empty.resize(4 + kTextBytes, 0);
  EXPECT_FALSE(ParseHostMessage(empty));
  // Text that isn't UTF-8 is refused.
  std::vector<uint8_t> bad = {25, 0, 0, 0, 0xFF};
  bad.resize(4 + kTextBytes, 0);
  EXPECT_FALSE(ParseHostMessage(bad));
}

TEST(EmbedProtocolTest, TextInputLayout) {
  std::vector<uint8_t> packet = EncodeTextInput({true, 10.5f, 20, 1, 18});
  ASSERT_EQ(packet.size(), 24u);
  EXPECT_EQ(packet[0], 5);
  EXPECT_EQ(packet[4], 1);
  // 10.5f is 0x41280000, little-endian.
  EXPECT_EQ(packet[8], 0);
  EXPECT_EQ(packet[9], 0);
  EXPECT_EQ(packet[10], 0x28);
  EXPECT_EQ(packet[11], 0x41);
}

TEST(EmbedProtocolTest, ClipboardMessages) {
  EXPECT_EQ(EncodeClipboardOffer(Selection::kPrimary, true),
            (std::vector<uint8_t>{6, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0}));
  EXPECT_EQ(EncodeClipboardTypes(Selection::kClipboard),
            (std::vector<uint8_t>{8, 0, 0, 0, 0, 0, 0, 0}));
  std::vector<uint8_t> read =
      EncodeClipboardRead(Selection::kClipboard, "text/html");
  ASSERT_EQ(read.size(), 8 + kMimeBytes);
  ASSERT_LE(read.size(), kMaxMessage);
  EXPECT_EQ(read[0], 7);
  EXPECT_EQ(std::string(read.begin() + 8, read.begin() + 17), "text/html");
  EXPECT_EQ(read[17], 0);
  // A type too long to send is sent as none, which the host answers empty.
  std::vector<uint8_t> long_read =
      EncodeClipboardRead(Selection::kClipboard, std::string(200, 'a'));
  ASSERT_EQ(long_read.size(), 8 + kMimeBytes);
  EXPECT_EQ(long_read[8], 0);
  // One that fills the field exactly is sent whole.
  std::vector<uint8_t> full_read =
      EncodeClipboardRead(Selection::kClipboard, std::string(kMimeBytes, 'a'));
  ASSERT_EQ(full_read.size(), 8 + kMimeBytes);
  EXPECT_EQ(full_read.back(), 'a');

  const std::vector<uint8_t> text = {'h', 'i'};
  EXPECT_EQ(EncodeClipboardData({{"text/plain", text}}),
            (std::vector<uint8_t>{10, 0, 0, 0, 't', 'e', 'x', 't', '/', 'p',
                                  'l', 'a', 'i', 'n', 2, 0, 0, 0, 'h', 'i'}));

  std::optional<HostMessage> clipboard =
      ParseHostMessage(std::vector<uint8_t>{26, 0, 0, 0, 3, 0, 0, 0});
  ASSERT_TRUE(clipboard);
  ASSERT_TRUE(std::holds_alternative<Clipboard>(*clipboard));
  EXPECT_TRUE(std::get<Clipboard>(*clipboard).clipboard);
  EXPECT_TRUE(std::get<Clipboard>(*clipboard).primary);

  std::optional<HostMessage> changed = ParseHostMessage(
      std::vector<uint8_t>{27, 0, 0, 0, 1, 0, 0, 0, 2, 0, 0, 0});
  ASSERT_TRUE(changed);
  ASSERT_TRUE(std::holds_alternative<SelectionChanged>(*changed));
  EXPECT_EQ(std::get<SelectionChanged>(*changed).selection,
            Selection::kPrimary);
  EXPECT_EQ(std::get<SelectionChanged>(*changed).state,
            SelectionState::kRefused);
  // A selection or a state it doesn't know is refused.
  EXPECT_FALSE(ParseHostMessage(
      std::vector<uint8_t>{27, 0, 0, 0, 2, 0, 0, 0, 0, 0, 0, 0}));
  EXPECT_FALSE(ParseHostMessage(
      std::vector<uint8_t>{27, 0, 0, 0, 0, 0, 0, 0, 3, 0, 0, 0}));
  for (const HostMessage& message : {*clipboard, *changed}) {
    EXPECT_EQ(ParseHostMessage(EncodeHostMessageForTest(message)).has_value(),
              true);
  }
}

}  // namespace
}  // namespace ui::embed
