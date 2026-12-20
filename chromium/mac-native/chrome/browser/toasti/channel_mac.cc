// Copyright 2026 Netko Labs. MIT license.
#include "chrome/browser/toasti/channel_mac.h"
#include <fcntl.h>
#include <sys/stat.h>
#include <unistd.h>

#include "base/files/file_descriptor_watcher_posix.h"
#include "base/files/scoped_file.h"
#include "base/functional/bind.h"
#include "base/json/json_reader.h"
#include "base/json/json_writer.h"
#include "base/posix/eintr_wrapper.h"
#include "base/task/single_thread_task_runner.h"
#include "chrome/browser/lifetime/application_lifetime.h"

namespace toasti {
Channel::Channel() = default;
Channel::~Channel() = default;

bool Channel::Valid(int fd) {
  struct stat st;
  return fstat(fd, &st) == 0 && (S_ISFIFO(st.st_mode) || S_ISSOCK(st.st_mode));
}

void Channel::StartReading() {
  for (int fd : {read_.get(), write_.get()}) {
    int flags = fcntl(fd, F_GETFL);
    if (flags < 0 || fcntl(fd, F_SETFL, flags | O_NONBLOCK) < 0 ||
        fcntl(fd, F_SETFD, FD_CLOEXEC) < 0) {
      return Shutdown();
    }
  }
  reader_ = base::FileDescriptorWatcher::WatchReadable(
      read_.get(), base::BindRepeating(&Channel::Read, base::Unretained(this)));
  if (!reader_)
    return Shutdown();
  Send(base::DictValue()
           .Set("type", "hello")
           .Set("version", 1)
           .Set("features",
                base::ListValue()
                    .Append("webContents")
                    .Append("mute")
                    .Append("faviconDeltas")));
}

void Channel::Send(const base::DictValue& message) {
  if (!reader_)
    return;
  auto json = base::WriteJson(message);
  if (!json || json->size() >= kLimit ||
      out_.size() + json->size() >= kLimit * 2) {
    return Shutdown();
  }
  out_.append(*json).push_back('\n');
  if (!writer_)
    Write();
}

void Channel::Shutdown() {
  if (closing_)
    return;
  closing_ = true;
  reader_.reset();
  writer_.reset();
  // Never destroy contents in a navigation or layer callback.
  base::SingleThreadTaskRunner::GetCurrentDefault()->PostTask(
      FROM_HERE, base::BindOnce(&Channel::Quit, weak_.GetWeakPtr()));
}

void Channel::Quit() {
  ClosePages();
  chrome::ExitIgnoreUnloadHandlers();
}

void Channel::Read() {
  char bytes[16384];
  ssize_t n = HANDLE_EINTR(read(read_.get(), bytes, sizeof(bytes)));
  if (n < 0 && (errno == EAGAIN || errno == EWOULDBLOCK))
    return;
  if (n <= 0)
    return Shutdown();
  in_.append(bytes, n);
  while (!closing_) {
    auto end = in_.find('\n');
    if (end == std::string::npos) {
      if (in_.size() >= kLimit)
        Shutdown();
      return;
    }
    if (end >= kLimit)
      return Shutdown();
    auto command = base::JSONReader::ReadDict(
        std::string_view(in_).substr(0, end), base::JSON_PARSE_RFC);
    in_.erase(0, end + 1);
    if (!command || !command->FindString("type"))
      return Shutdown();
    Command(*command);
  }
}

void Channel::Write() {
  while (!out_.empty()) {
    ssize_t n = HANDLE_EINTR(write(write_.get(), out_.data(), out_.size()));
    if (n < 0 && (errno == EAGAIN || errno == EWOULDBLOCK)) {
      if (!writer_) {
        writer_ = base::FileDescriptorWatcher::WatchWritable(
            write_.get(),
            base::BindRepeating(&Channel::Write, base::Unretained(this)));
      }
      return;
    }
    if (n <= 0)
      return Shutdown();
    out_.erase(0, n);
  }
  writer_.reset();
}
}  // namespace toasti
