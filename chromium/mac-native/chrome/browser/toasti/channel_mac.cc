// Copyright 2026 Netko Labs. MIT license.
#include "chrome/browser/toasti/channel_mac.h"

#include <fcntl.h>
#include <sys/stat.h>
#include <unistd.h>

#include <utility>

#include "base/files/file_descriptor_watcher_posix.h"
#include "base/files/scoped_file.h"
#include "base/functional/bind.h"
#include "base/json/json_reader.h"
#include "base/json/json_writer.h"
#include "base/logging.h"
#include "base/posix/eintr_wrapper.h"
#include "base/strings/strcat.h"
#include "base/strings/string_util.h"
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
  if (!reader_) {
    return Shutdown();
  }
  Send(base::DictValue()
           .Set("type", "hello")
           .Set("version", 1)
           .Set("features", base::ListValue()
                                .Append("webContents")
                                .Append("mute")
                                .Append("devtools")
                                .Append("faviconDeltas")
                                .Append("pieces")
                                .Append("bookmarks")
                                .Append("historyImport")
                                .Append("importResults")
                                .Append("extensions")
                                .Append("extensionInstall")));
}

void Channel::Send(const base::DictValue& message) {
  if (!reader_) {
    return;
  }
  auto json = base::WriteJson(message);
  if (!json || json->size() > kMaxMessage) {
    // Quitting over it would quit again at every start: the shell goes
    // without this one.
    LOG(ERROR) << "Toasti: a message was too long or too deep to send";
    return;
  }
  // The shell stopped reading.
  if (waiting_ > kMaxMessage) {
    return Shutdown();
  }
  std::string_view rest = *json;
  if (rest.size() < kLimit) {
    Push(base::StrCat({rest, "\n"}));
  } else {
    while (!rest.empty()) {
      std::string_view piece = base::TruncateUTF8ToByteSize(rest, kPiece);
      rest.remove_prefix(piece.size());
      Push(base::StrCat({rest.empty() ? "-" : "+", piece, "\n"}));
    }
  }
  if (!writer_) {
    Write();
  }
}

void Channel::SendLatest(base::DictValue message) {
  if (waiting_ == 0) {
    return Send(message);
  }
  latest_ = std::move(message);
}

void Channel::Push(std::string line) {
  waiting_ += line.size();
  out_.push_back(std::move(line));
}

void Channel::Shutdown() {
  if (closing_) {
    return;
  }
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
  if (n < 0 && (errno == EAGAIN || errno == EWOULDBLOCK)) {
    return;
  }
  if (n <= 0) {
    return Shutdown();
  }
  in_.append(bytes, n);
  while (!closing_) {
    auto end = in_.find('\n');
    if (end == std::string::npos) {
      if (in_.size() >= kLimit) {
        Shutdown();
      }
      return;
    }
    if (end >= kLimit) {
      return Shutdown();
    }
    std::string line = in_.substr(0, end);
    in_.erase(0, end + 1);
    if (line.starts_with('+') || line.starts_with('-')) {
      partial_.append(line, 1);
      if (partial_.size() > kMaxMessage) {
        return Shutdown();
      }
      if (line.starts_with('+')) {
        continue;
      }
      line = std::exchange(partial_, std::string());
    }
    // A title cut in the middle of an emoji is no reason to quit.
    auto command = base::JSONReader::ReadDict(
        line, base::JSON_PARSE_RFC | base::JSON_REPLACE_INVALID_CHARACTERS);
    if (!command || !command->FindString("type")) {
      return Shutdown();
    }
    Command(*command);
  }
}

void Channel::Write() {
  while (!out_.empty()) {
    std::string_view line = std::string_view(out_.front()).substr(sent_);
    ssize_t n = HANDLE_EINTR(write(write_.get(), line.data(), line.size()));
    if (n < 0 && (errno == EAGAIN || errno == EWOULDBLOCK)) {
      if (!writer_) {
        writer_ = base::FileDescriptorWatcher::WatchWritable(
            write_.get(),
            base::BindRepeating(&Channel::Write, base::Unretained(this)));
      }
      return;
    }
    if (n <= 0) {
      return Shutdown();
    }
    waiting_ -= n;
    sent_ += n;
    if (sent_ == out_.front().size()) {
      out_.pop_front();
      sent_ = 0;
    }
  }
  writer_.reset();
  if (auto latest = std::exchange(latest_, std::nullopt)) {
    Send(*latest);
  }
}
}  // namespace toasti
