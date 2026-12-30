// Copyright 2026 Netko Labs. MIT license.
#ifndef CHROME_BROWSER_TOASTI_LIBRARY_MAC_H_
#define CHROME_BROWSER_TOASTI_LIBRARY_MAC_H_

#include <optional>

#include "base/memory/raw_ptr.h"
#include "base/values.h"
#include "chrome/browser/dashi/dashi_bookmarks.h"
#include "chrome/browser/dashi/dashi_extensions.h"
#include "chrome/browser/dashi/dashi_history.h"
#include "chrome/browser/dashi/dashi_link.h"
#include "url/gurl.h"

class Profile;

namespace content {
class WebContents;
}

namespace toasti {

class Channel;

// The profile's bookmarks, history and extensions over the pipe: the Linux
// bridge's own code and messages (chromium/ui-bridge; docs/bridge.md,
// "History", "Bookmarks" and "Extensions").
class Library final : public dashi::ShellLink {
 public:
  Library(Channel* channel, Profile* profile);
  ~Library() override;

  // False when `message` is about none of them.
  bool Handle(const base::DictValue& message);

  // `extensionAction`: a click on its button over `page`. The popup to show,
  // when it has one.
  std::optional<GURL> ClickExtension(const base::DictValue& message,
                                     content::WebContents* page);

 private:
  bool connected() const override;
  void WriteMessage(base::DictValue message) override;

  raw_ptr<Channel> channel_;
  dashi::Bookmarks bookmarks_;
  dashi::History history_;
  dashi::Extensions extensions_;
};
}  // namespace toasti
#endif
