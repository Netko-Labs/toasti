// Copyright 2026 Netko Labs. MIT License (dashi-browser's LICENSE).

#include "ui/ozone/platform/dashi/host/frame_sender.h"

#include <fcntl.h>
#include <sys/socket.h>
#include <sys/un.h>
#include <unistd.h>

#include <cstring>
#include <optional>
#include <utility>
#include <vector>

#include "base/files/scoped_file.h"
#include "base/files/scoped_temp_dir.h"
#include "base/functional/bind.h"
#include "base/run_loop.h"
#include "base/test/task_environment.h"
#include "testing/gtest/include/gtest/gtest.h"
#include "ui/ozone/platform/dashi/common/embed_protocol.h"
#include "ui/ozone/platform/dashi/host/dashi_buffer.h"
#include "ui/ozone/platform/dashi/host/embed_link.h"

namespace ui {
namespace {

struct Ack {
  uint32_t frame_id;
  bool presented;
  bool operator==(const Ack&) const = default;
};

// A Metal host on the other end of the socket.
class FakeHost {
 public:
  bool Connect(const base::FilePath& path) {
    fd_.reset(socket(AF_UNIX, SOCK_SEQPACKET | SOCK_CLOEXEC, 0));
    sockaddr_un address = {};
    address.sun_family = AF_UNIX;
    strncpy(address.sun_path, path.value().c_str(),
            sizeof(address.sun_path) - 1);
    return connect(fd_.get(), reinterpret_cast<sockaddr*>(&address),
                   sizeof(address)) == 0;
  }

  // One packet, and whether a descriptor came with it.
  std::optional<std::pair<std::vector<uint8_t>, bool>> Read() {
    uint8_t data[embed::kMaxMessage];
    iovec iov = {data, sizeof(data)};
    alignas(cmsghdr) char control[CMSG_SPACE(sizeof(int))];
    msghdr message = {};
    message.msg_iov = &iov;
    message.msg_iovlen = 1;
    message.msg_control = control;
    message.msg_controllen = sizeof(control);
    ssize_t size = recvmsg(fd_.get(), &message, MSG_DONTWAIT);
    if (size <= 0) {
      return std::nullopt;
    }
    bool has_fd = false;
    for (cmsghdr* header = CMSG_FIRSTHDR(&message); header;
         header = CMSG_NXTHDR(&message, header)) {
      if (header->cmsg_type == SCM_RIGHTS) {
        int fd;
        memcpy(&fd, CMSG_DATA(header), sizeof(fd));
        close(fd);
        has_fd = true;
      }
    }
    return std::make_pair(std::vector<uint8_t>(data, data + size), has_fd);
  }

  void Send(const embed::HostMessage& message) {
    std::vector<uint8_t> packet = embed::EncodeHostMessageForTest(message);
    ASSERT_EQ(send(fd_.get(), packet.data(), packet.size(), 0),
              static_cast<ssize_t>(packet.size()));
  }

  void Close() { fd_.reset(); }

 private:
  base::ScopedFD fd_;
};

class FrameSenderTest : public testing::Test, public EmbedLink::Delegate {
 protected:
  void SetUp() override {
    ASSERT_TRUE(dir_.CreateUniqueTempDir());
    link_ = std::make_unique<EmbedLink>(dir_.GetPath().Append("embed.sock"),
                                        this);
    ASSERT_TRUE(link_->Listen());
    sender_ = std::make_unique<FrameSender>(
        link_.get(), base::BindRepeating(&FrameSenderTest::OnAck,
                                         base::Unretained(this)));
  }

  void ConnectHost() {
    ASSERT_TRUE(host_.Connect(link_->path()));
    base::RunLoop().RunUntilIdle();
    ASSERT_TRUE(link_->is_connected());
    auto hello = host_.Read();
    ASSERT_TRUE(hello);
    EXPECT_EQ(hello->first, embed::EncodeHello());
  }

  DashiBuffer MakeBuffer(uint32_t id) {
    DashiBuffer buffer;
    buffer.id = id;
    buffer.fd.reset(open("/dev/null", O_RDONLY | O_CLOEXEC));
    buffer.size = gfx::Size(64, 32);
    buffer.stride = 256;
    buffer.fourcc = embed::kArgb8888;
    return buffer;
  }

  void OnAck(uint32_t frame_id, bool presented) {
    acks_.push_back({frame_id, presented});
  }

  // EmbedLink::Delegate:
  void OnHostConnected() override { sender_->OnHostConnected(); }
  void OnHostDisconnected() override { sender_->OnHostDisconnected(); }
  void OnHostMessage(const embed::HostMessage& message) override {
    if (const auto* release = std::get_if<embed::Release>(&message)) {
      sender_->OnRelease(release->buffer);
    }
  }

  base::test::TaskEnvironment task_environment_{
      base::test::TaskEnvironment::MainThreadType::UI};
  base::ScopedTempDir dir_;
  std::unique_ptr<EmbedLink> link_;
  std::unique_ptr<FrameSender> sender_;
  FakeHost host_;
  std::vector<Ack> acks_;
};

TEST_F(FrameSenderTest, WithoutHostFramesAreDropped) {
  sender_->Commit(1, MakeBuffer(1));
  EXPECT_EQ(acks_, (std::vector<Ack>{{1, false}}));
}

TEST_F(FrameSenderTest, SendsDescriptorOncePerBuffer) {
  ConnectHost();
  DashiBuffer a = MakeBuffer(1);
  DashiBuffer b = MakeBuffer(2);
  sender_->Commit(1, a);
  sender_->Commit(2, b);
  host_.Send(embed::Release{1});
  base::RunLoop().RunUntilIdle();
  sender_->Commit(3, a);

  auto first = host_.Read();
  auto second = host_.Read();
  auto third = host_.Read();
  ASSERT_TRUE(first && second && third);
  EXPECT_TRUE(first->second);
  EXPECT_TRUE(second->second);
  EXPECT_FALSE(third->second);
}

TEST_F(FrameSenderTest, AcksWhenThePreviousBufferIsReleased) {
  ConnectHost();
  sender_->Commit(1, MakeBuffer(1));
  // The first frame doesn't hold anything back.
  EXPECT_EQ(acks_, (std::vector<Ack>{{1, true}}));
  sender_->Commit(2, MakeBuffer(2));
  EXPECT_EQ(acks_.size(), 1u);

  host_.Send(embed::Release{1});
  base::RunLoop().RunUntilIdle();
  EXPECT_EQ(acks_, (std::vector<Ack>{{1, true}, {2, true}}));
}

TEST_F(FrameSenderTest, ReleaseOfALaterBufferAcksSkippedFrames) {
  ConnectHost();
  sender_->Commit(1, MakeBuffer(1));
  sender_->Commit(2, MakeBuffer(2));
  sender_->Commit(3, MakeBuffer(3));
  // The host skipped frame 2 and painted 3: it releases 1, then 2.
  host_.Send(embed::Release{2});
  base::RunLoop().RunUntilIdle();
  EXPECT_EQ(acks_, (std::vector<Ack>{{1, true}, {2, true}, {3, true}}));
}

TEST_F(FrameSenderTest, DisconnectAcksEverythingUnpresented) {
  ConnectHost();
  sender_->Commit(1, MakeBuffer(1));
  sender_->Commit(2, MakeBuffer(2));
  host_.Close();
  base::RunLoop().RunUntilIdle();
  EXPECT_FALSE(link_->is_connected());
  EXPECT_EQ(acks_, (std::vector<Ack>{{1, true}, {2, false}}));
}

TEST_F(FrameSenderTest, SoftwareAfterGpuResetDoesNotWaitForOldRelease) {
  ConnectHost();
  sender_->Commit(1, MakeBuffer(1));
  sender_->Commit(2, MakeBuffer(2));
  sender_->Retire(1);
  sender_->Retire(2);
  EXPECT_EQ(acks_, (std::vector<Ack>{{1, true}, {2, false}}));

  auto software = MakeBuffer(1);
  software.fourcc = embed::kShmBgra;
  sender_->Commit(3, software);
  EXPECT_EQ(acks_, (std::vector<Ack>{{1, true}, {2, false}, {3, true}}));
  for (int i = 0; i < 4; ++i) {
    ASSERT_TRUE(host_.Read());
  }
  auto frame = host_.Read();
  ASSERT_TRUE(frame);
  EXPECT_TRUE(frame->second);
}

TEST_F(FrameSenderTest, RetireOnlyForSentBuffers) {
  ConnectHost();
  sender_->Retire(9);
  EXPECT_FALSE(host_.Read());
  sender_->Commit(1, MakeBuffer(4));
  ASSERT_TRUE(host_.Read());
  sender_->Retire(4);
  auto retire = host_.Read();
  ASSERT_TRUE(retire);
  EXPECT_EQ(retire->first, embed::EncodeRetire(4));
}

}  // namespace
}  // namespace ui
