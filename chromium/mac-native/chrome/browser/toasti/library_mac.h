// Copyright 2026 Netko Labs. MIT license.
#ifndef CHROME_BROWSER_TOASTI_LIBRARY_MAC_H_
#define CHROME_BROWSER_TOASTI_LIBRARY_MAC_H_

#include "base/memory/raw_ptr.h"
#include "base/values.h"
#include "chrome/browser/dashi/dashi_bookmarks.h"
#include "chrome/browser/dashi/dashi_history.h"
#include "chrome/browser/dashi/dashi_link.h"

class Profile;

namespace toasti {

class Channel;

// The profile's bookmarks and history over the pipe: the Linux bridge's own
// code and messages (chromium/ui-bridge; docs/bridge.md, "History" and
// "Bookmarks").
class Library final : public dashi::ShellLink {
 public:
  Library(Channel* channel, Profile* profile);
  ~Library() override;

  // False when `message` isn't about either.
  bool Handle(const base::DictValue& message);

 private:
  bool connected() const override;
  void WriteMessage(base::DictValue message) override;

  raw_ptr<Channel> channel_;
  dashi::Bookmarks bookmarks_;
  dashi::History history_;
};
}  // namespace toasti
#endif
