// Copyright 2026 Netko Labs. MIT license.
#ifndef CHROME_BROWSER_TOASTI_CHANNEL_MAC_H_
#define CHROME_BROWSER_TOASTI_CHANNEL_MAC_H_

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

 protected:
  virtual ~Channel();
  virtual void Command(const base::DictValue& message) = 0;
  virtual void ClosePages() = 0;

  void Send(const base::DictValue& message);

  void Shutdown();

 private:
  static constexpr size_t kLimit = 1024 * 1024;

  void Quit();

  void Read();

  void Write();

  base::ScopedFD read_{3};
  base::ScopedFD write_{4};
  std::unique_ptr<base::FileDescriptorWatcher::Controller> reader_;
  std::unique_ptr<base::FileDescriptorWatcher::Controller> writer_;
  bool closing_ = false;
  std::string in_;
  std::string out_;
  base::WeakPtrFactory<Channel> weak_{this};
};
}  // namespace toasti
#endif
