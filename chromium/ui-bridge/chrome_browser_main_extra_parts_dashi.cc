// Copyright 2026 Netko Labs. MIT License (dashi-browser's LICENSE).

#include "chrome/browser/dashi/chrome_browser_main_extra_parts_dashi.h"

#include "base/command_line.h"
#include "base/files/file_path.h"
#include "chrome/browser/browser_process.h"
#include "chrome/browser/dashi/dashi_bridge.h"
#include "chrome/browser/dashi/restored_tabs.h"
#include "chrome/browser/prefs/session_startup_pref.h"
#include "chrome/browser/profiles/profile.h"
#include "chrome/common/pref_names.h"
#include "components/performance_manager/public/user_tuning/prefs.h"
#include "components/prefs/pref_service.h"

namespace dashi {

ChromeBrowserMainExtraPartsDashi::ChromeBrowserMainExtraPartsDashi() = default;
ChromeBrowserMainExtraPartsDashi::~ChromeBrowserMainExtraPartsDashi() =
    default;

void ChromeBrowserMainExtraPartsDashi::PostProfileInit(
    Profile* profile,
    bool is_initial_profile) {
  // Before the startup browser is made, so this start already restores and
  // its new tab is the shell's.
  if (!base::CommandLine::ForCurrentProcess()->HasSwitch(kDashiBridgeSocket) ||
      profile->IsOffTheRecord()) {
    return;
  }
  // Memory Saver is browser-wide. Change only the registered default, so
  // policy and an explicit choice in Local State still win. Chromium owns
  // eligibility (media, edits, capture, exceptions) and the balanced timer.
  if (is_initial_profile) {
    namespace tuning = performance_manager::user_tuning::prefs;
    g_browser_process->local_state()->SetDefaultPrefValue(
        tuning::kMemorySaverModeState,
        base::Value(static_cast<int>(tuning::MemorySaverModeState::kEnabled)));
  }
  // Tabs the restore brings back stay silent until the person uses them;
  // made now, it sees them inserted, before any loads.
  if (!restored_tabs_) {
    restored_tabs_ = std::make_unique<RestoredTabs>();
  }
  PrefService* pref_service = profile->GetPrefs();
  // The NewTabPageLocation policy's pref, which rewrites chrome://newtab
  // (HandleNewTabPageLocationOverride); a policy that sets it still wins.
  if (!pref_service->IsManagedPreference(
          prefs::kNewTabPageLocationOverride)) {
    pref_service->SetString(prefs::kNewTabPageLocationOverride,
                            kShellNewTabUrl);
  }
  // Chrome's print preview is WebUI the shell can't show, so window.print()
  // would block the page behind it. Until Metal draws a print sheet, print is
  // off: script prints return at once and IDC_PRINT is disabled. A policy
  // that sets it still wins.
  if (!pref_service->IsManagedPreference(prefs::kPrintingEnabled)) {
    pref_service->SetBoolean(prefs::kPrintingEnabled, false);
  }
  if (SessionStartupPref::TypeIsManaged(pref_service)) {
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
  restored_tabs_.reset();
}

}  // namespace dashi
