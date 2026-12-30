// Copyright 2026 Netko Labs. MIT license.
#ifndef CHROME_BROWSER_TOASTI_EXTENSION_FRAME_MAC_H_
#define CHROME_BROWSER_TOASTI_EXTENSION_FRAME_MAC_H_

#include <memory>

#include "base/functional/callback.h"
#include "ui/base/base_window.h"
#include "ui/gfx/geometry/size.h"

namespace toasti {
// ui::BaseWindow's destructor isn't virtual.
class ExtensionFrame : public ui::BaseWindow {
 public:
  virtual ~ExtensionFrame() = default;
};

// A window that is never shown, for what Chromium only does given one. Mirin
// owns the window on screen, in another process: chrome.permissions.request
// refuses to ask without a native window here. `size` is the page's.
std::unique_ptr<ExtensionFrame> CreateExtensionFrame(
    base::RepeatingCallback<gfx::Size()> size);
}  // namespace toasti
#endif
