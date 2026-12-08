// Copyright 2026 Netko Labs. MIT License (dashi-browser's LICENSE).

#include "ui/ozone/platform/dashi/common/embed_protocol.h"

#include <cstdint>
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

TEST(EmbedProtocolTest, HostMessagesRoundTrip) {
  const HostMessage messages[] = {
      Configure{1280, 800, 1.5f},
      Release{77},
      Pointer{PointerAction::kDown, 1, 10.5f, 20.25f, kShift | kControl, 2},
      Scroll{1, 2, -3.5f, 40, kAlt},
      Focus{true},
      Presented{9, 123'456'789'000, 8'333'333},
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

TEST(EmbedProtocolTest, RejectsUnknownPointerAction) {
  std::vector<uint8_t> packet =
      EncodeHostMessageForTest(Pointer{PointerAction::kLeave, 0, 0, 0, 0, 0});
  packet[4] = 4;
  EXPECT_FALSE(ParseHostMessage(packet));
}

}  // namespace
}  // namespace ui::embed
