// Copyright 2026 Netko Labs. MIT license.
#ifndef CHROME_BROWSER_TOASTI_CHANNEL_MAC_H_
#define CHROME_BROWSER_TOASTI_CHANNEL_MAC_H_

#include <deque>
#include <optional>
#include <string>

#include "base/files/file_descriptor_watcher_posix.h"
#include "base/files/scoped_file.h"
#include "base/memory/weak_ptr.h"
#include "base/values.h"

namespace toasti {

// One inherited pair of byte streams. No listener, debugging session or
// access to arbitrary browser commands. Keep disk and network off the UI
// thread and bound the buffers if either end stops making progress.
class Channel {
 public:
  Channel();
  static bool Valid(int fd);

  void StartReading();

  void Send(const base::DictValue& message);
  // For a message that replaces the one before it: while the pipe is busy it
  // waits, and only the newest goes. A long tree sent after every edit would
  // otherwise pile up faster than the shell reads.
  void SendLatest(base::DictValue message);

 protected:
  virtual ~Channel();
  virtual void Command(const base::DictValue& message) = 0;
  virtual void ClosePages() = 0;

  void Shutdown();

 private:
  static constexpr size_t kLimit = 1024 * 1024;
  // A longer message goes as pieces of this size, a line each: "+" and the
  // text, "-" on the last (docs/bridge.md, "Version 1").
  static constexpr size_t kPiece = kLimit / 2;
  // The longest message either side takes, all its pieces together.
  static constexpr size_t kMaxMessage = 64 * kLimit;

  void Push(std::string line);
  void Quit();

  void Read();

  void Write();

  base::ScopedFD read_{3};
  base::ScopedFD write_{4};
  std::unique_ptr<base::FileDescriptorWatcher::Controller> reader_;
  std::unique_ptr<base::FileDescriptorWatcher::Controller> writer_;
  bool closing_ = false;
  std::string in_;
  // The pieces read so far of a message that isn't whole yet.
  std::string partial_;
  // Lines to write: `sent_` bytes of the first are gone, `waiting_` are left
  // in all.
  std::deque<std::string> out_;
  size_t sent_ = 0;
  size_t waiting_ = 0;
  std::optional<base::DictValue> latest_;
  base::WeakPtrFactory<Channel> weak_{this};
};
}  // namespace toasti
#endif
