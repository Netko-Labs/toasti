// Copyright 2026 Netko Labs. MIT license.
#include "chrome/browser/toasti/browser_mac.h"

#import <AppKit/AppKit.h>

#include <memory>

#include "base/command_line.h"
#include "base/no_destructor.h"
#include "chrome/browser/toasti/pages_mac.h"
#include "chrome/common/chrome_switches.h"

namespace toasti {
namespace {
std::unique_ptr<Pages>& Instance() {
  static base::NoDestructor<std::unique_ptr<Pages>> pages;
  return *pages;
}
}  // namespace

void Start(Profile* profile) {
  const auto* command = base::CommandLine::ForCurrentProcess();
  if (command->HasSwitch("toasti-web-contents") &&
      command->HasSwitch(switches::kNoStartupWindow) && Channel::Valid(3) &&
      Channel::Valid(4)) {
    [NSApp setActivationPolicy:NSApplicationActivationPolicyProhibited];
    Instance() = std::make_unique<Pages>(profile);
  }
}

void Stop() {
  Instance().reset();
}
}  // namespace toasti
