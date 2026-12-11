// Copyright 2026 Netko Labs. MIT License (dashi-browser's LICENSE).

#include "chrome/browser/dashi/chrome_browser_main_extra_parts_dashi.h"

#include "base/command_line.h"
#include "base/files/file_path.h"
#include "chrome/browser/dashi/dashi_bridge.h"
#include "chrome/browser/prefs/session_startup_pref.h"
#include "chrome/browser/profiles/profile.h"

namespace dashi {

ChromeBrowserMainExtraPartsDashi::ChromeBrowserMainExtraPartsDashi() = default;
ChromeBrowserMainExtraPartsDashi::~ChromeBrowserMainExtraPartsDashi() =
    default;

void ChromeBrowserMainExtraPartsDashi::PostProfileInit(
    Profile* profile,
    bool is_initial_profile) {
  // Before the startup browser is made, so this start already restores.
  if (!base::CommandLine::ForCurrentProcess()->HasSwitch(kDashiBridgeSocket) ||
      profile->IsOffTheRecord() ||
      SessionStartupPref::TypeIsManaged(profile->GetPrefs())) {
    return;
  }
  if (SessionStartupPref::GetStartupPref(profile).type !=
      SessionStartupPref::LAST) {
    SessionStartupPref::SetStartupPref(
        profile, SessionStartupPref(SessionStartupPref::LAST));
  }
}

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
