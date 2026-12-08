// Copyright 2026 Netko Labs. MIT License (dashi-browser's LICENSE).

#ifndef UI_OZONE_PLATFORM_DASHI_HOST_EMBED_LINK_H_
#define UI_OZONE_PLATFORM_DASHI_HOST_EMBED_LINK_H_

#include <cstdint>
#include <vector>

#include "base/files/file_path.h"
#include "base/files/scoped_file.h"
#include "base/memory/raw_ptr.h"
#include "base/message_loop/message_pump_for_ui.h"
#include "ui/ozone/platform/dashi/common/embed_protocol.h"

namespace ui {

// One window's socket: listens at `path`, takes one Metal host at a time (a
// new one replaces the old), reads what it says on the UI thread, and sends
// it frames. Lives on the browser's UI thread.
class EmbedLink : public base::MessagePumpForUI::FdWatcher {
 public:
  class Delegate {
   public:
    virtual void OnHostConnected() = 0;
    virtual void OnHostDisconnected() = 0;
    virtual void OnHostMessage(const embed::HostMessage& message) = 0;

   protected:
    virtual ~Delegate() = default;
  };

  EmbedLink(base::FilePath path, Delegate* delegate);
  EmbedLink(const EmbedLink&) = delete;
  EmbedLink& operator=(const EmbedLink&) = delete;
  ~EmbedLink() override;

  // Starts listening; false (and logged) when the socket can't be made.
  bool Listen();

  bool is_connected() const { return connection_.is_valid(); }
  const base::FilePath& path() const { return path_; }

  // Sends one packet, with `fd` as SCM_RIGHTS when it is valid. A host too
  // slow to read loses it (the socket doesn't block the UI thread); false
  // then, or when no host is connected.
  bool Send(const std::vector<uint8_t>& packet, int fd = -1);

 private:
  // base::MessagePumpForUI::FdWatcher:
  void OnFileCanReadWithoutBlocking(int fd) override;
  void OnFileCanWriteWithoutBlocking(int fd) override {}

  void Accept();
  void ReadAll();
  void Disconnect();

  const base::FilePath path_;
  const raw_ptr<Delegate> delegate_;
  base::ScopedFD listener_;
  base::ScopedFD connection_;
  base::MessagePumpForUI::FdWatchController listener_watch_;
  base::MessagePumpForUI::FdWatchController connection_watch_;
};

}  // namespace ui

#endif  // UI_OZONE_PLATFORM_DASHI_HOST_EMBED_LINK_H_
