// Copyright 2026 Netko Labs. MIT License (dashi-browser's LICENSE).

#include "chrome/browser/dashi/chrome_browser_main_extra_parts_dashi.h"

#include "base/command_line.h"
#include "base/files/file_path.h"
#include "chrome/browser/dashi/dashi_bridge.h"

namespace dashi {

ChromeBrowserMainExtraPartsDashi::ChromeBrowserMainExtraPartsDashi() = default;
ChromeBrowserMainExtraPartsDashi::~ChromeBrowserMainExtraPartsDashi() =
    default;

void ChromeBrowserMainExtraPartsDashi::PostBrowserStart() {
  base::FilePath socket =
      base::CommandLine::ForCurrentProcess()->GetSwitchValuePath(
          kDashiBridgeSocket);
  if (!socket.empty()) {
    bridge_ = std::make_unique<DashiBridge>(socket);
  }
}

void ChromeBrowserMainExtraPartsDashi::PostMainMessageLoopRun() {
  bridge_.reset();
}

}  // namespace dashi
