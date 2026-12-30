// Copyright 2026 Netko Labs. MIT License (Toasti's LICENSE).

#ifndef CHROME_BROWSER_DASHI_DASHI_LINK_H_
#define CHROME_BROWSER_DASHI_DASHI_LINK_H_

#include "base/values.h"

namespace dashi {

// The way to the shell: the bridge's socket on Linux, the browser's pipe on
// macOS (chromium/mac-native/chrome/browser/toasti/library_mac.h). What talks
// through it builds on both.
class ShellLink {
 public:
  virtual bool connected() const = 0;
  // Sends `message` (its "type" set) to the shell.
  virtual void WriteMessage(base::DictValue message) = 0;

 protected:
  virtual ~ShellLink() = default;
};

}  // namespace dashi

#endif  // CHROME_BROWSER_DASHI_DASHI_LINK_H_
