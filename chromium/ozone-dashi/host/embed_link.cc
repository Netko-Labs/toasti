// Copyright 2026 Netko Labs. MIT License (dashi-browser's LICENSE).

#include "ui/ozone/platform/dashi/host/embed_link.h"

#include <sys/socket.h>
#include <sys/un.h>
#include <unistd.h>

#include <array>
#include <cerrno>
#include <cstring>

#include "base/compiler_specific.h"
#include "base/location.h"
#include "base/logging.h"
#include "base/posix/eintr_wrapper.h"
#include "base/task/current_thread.h"

namespace ui {

EmbedLink::EmbedLink(base::FilePath path, Delegate* delegate)
    : path_(std::move(path)),
      delegate_(delegate),
      listener_watch_(FROM_HERE),
      connection_watch_(FROM_HERE) {}

EmbedLink::~EmbedLink() {
  connection_watch_.StopWatchingFileDescriptor();
  listener_watch_.StopWatchingFileDescriptor();
  if (listener_.is_valid()) {
    unlink(path_.value().c_str());
  }
}

bool EmbedLink::Listen() {
  sockaddr_un address = {};
  address.sun_family = AF_UNIX;
  const std::string& path = path_.value();
  if (path.empty() || path.size() >= sizeof(address.sun_path)) {
    LOG(ERROR) << "dashi: embed socket path is empty or too long: " << path;
    return false;
  }
  UNSAFE_BUFFERS(memcpy(address.sun_path, path.c_str(), path.size()));

  listener_.reset(
      socket(AF_UNIX, SOCK_SEQPACKET | SOCK_CLOEXEC | SOCK_NONBLOCK, 0));
  if (!listener_.is_valid()) {
    PLOG(ERROR) << "dashi: socket";
    return false;
  }
  unlink(path.c_str());
  if (bind(listener_.get(), reinterpret_cast<sockaddr*>(&address),
           sizeof(address)) != 0 ||
      listen(listener_.get(), 1) != 0) {
    PLOG(ERROR) << "dashi: listening at " << path;
    listener_.reset();
    return false;
  }
  if (!base::CurrentUIThread::Get()->WatchFileDescriptor(
          listener_.get(), /*persistent=*/true, base::MessagePumpForUI::WATCH_READ,
          &listener_watch_, this)) {
    LOG(ERROR) << "dashi: can't watch the embed socket";
    listener_.reset();
    return false;
  }
  VLOG(1) << "dashi: waiting for the Metal host at " << path;
  return true;
}

bool EmbedLink::Send(const std::vector<uint8_t>& packet, int fd) {
  if (!connection_.is_valid()) {
    return false;
  }
  iovec io = {const_cast<uint8_t*>(packet.data()), packet.size()};
  msghdr message = {};
  message.msg_iov = &io;
  message.msg_iovlen = 1;
  alignas(cmsghdr) std::array<char, CMSG_SPACE(sizeof(int))> control = {};
  if (fd >= 0) {
    message.msg_control = control.data();
    message.msg_controllen = control.size();
    cmsghdr* header = CMSG_FIRSTHDR(&message);
    header->cmsg_level = SOL_SOCKET;
    header->cmsg_type = SCM_RIGHTS;
    header->cmsg_len = CMSG_LEN(sizeof(int));
    UNSAFE_BUFFERS(memcpy(CMSG_DATA(header), &fd, sizeof(int)));
  }
  ssize_t sent = HANDLE_EINTR(
      sendmsg(connection_.get(), &message, MSG_NOSIGNAL | MSG_DONTWAIT));
  if (sent < 0) {
    if (errno != EAGAIN && errno != EWOULDBLOCK) {
      PLOG(WARNING) << "dashi: the Metal host went";
      Disconnect();
    }
    return false;
  }
  return true;
}

void EmbedLink::OnFileCanReadWithoutBlocking(int fd) {
  if (fd == listener_.get()) {
    Accept();
  } else if (fd == connection_.get()) {
    ReadAll();
  }
}

void EmbedLink::Accept() {
  base::ScopedFD accepted(HANDLE_EINTR(
      accept4(listener_.get(), nullptr, nullptr, SOCK_CLOEXEC | SOCK_NONBLOCK)));
  if (!accepted.is_valid()) {
    return;
  }
  if (connection_.is_valid()) {
    // A new host (the old one restarted before we heard it go): it wins.
    Disconnect();
  }
  connection_ = std::move(accepted);
  if (!base::CurrentUIThread::Get()->WatchFileDescriptor(
          connection_.get(), /*persistent=*/true,
          base::MessagePumpForUI::WATCH_READ, &connection_watch_, this)) {
    connection_.reset();
    return;
  }
  VLOG(1) << "dashi: the Metal host connected";
  Send(embed::EncodeHello());
  delegate_->OnHostConnected();
}

void EmbedLink::ReadAll() {
  std::array<uint8_t, embed::kMaxMessage> bytes;
  while (connection_.is_valid()) {
    ssize_t count = HANDLE_EINTR(
        recv(connection_.get(), bytes.data(), bytes.size(), MSG_DONTWAIT));
    if (count < 0) {
      if (errno != EAGAIN && errno != EWOULDBLOCK) {
        Disconnect();
      }
      return;
    }
    if (count == 0) {
      Disconnect();
      return;
    }
    auto message = embed::ParseHostMessage(
        base::span(bytes).first(static_cast<size_t>(count)));
    if (!message) {
      LOG(WARNING) << "dashi: a message from the Metal host it doesn't know ("
                   << count << " bytes)";
      continue;
    }
    delegate_->OnHostMessage(*message);
  }
}

void EmbedLink::Disconnect() {
  if (!connection_.is_valid()) {
    return;
  }
  connection_watch_.StopWatchingFileDescriptor();
  connection_.reset();
  VLOG(1) << "dashi: the Metal host disconnected";
  delegate_->OnHostDisconnected();
}

}  // namespace ui
