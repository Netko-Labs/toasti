// Copyright 2026 Netko Labs. MIT License (dashi-browser's LICENSE).

#ifndef CHROME_BROWSER_DASHI_CHROME_BROWSER_MAIN_EXTRA_PARTS_DASHI_H_
#define CHROME_BROWSER_DASHI_CHROME_BROWSER_MAIN_EXTRA_PARTS_DASHI_H_

#include <memory>

#include "chrome/browser/chrome_browser_main_extra_parts.h"

class Profile;

namespace dashi {

class DashiBridge;
class RestoredTabs;

// The switch that names the Metal shell's bridge socket; without it Chrome
// runs as it always does.
inline constexpr char kDashiBridgeSocket[] = "dashi-bridge-socket";

// What Chrome's new tab page (chrome://newtab) loads with the shell: a
// blank page, marked, that the shell shows its own new tab page for
// (packages/browser/src/state/internal.ts). Chrome's WebUI page, and the
// requests it makes to Google, never load.
inline constexpr char kShellNewTabUrl[] = "about:blank#toasti-newtab";

// Starts the bridge to the Metal shell once the browser is up. With the
// shell, Chrome continues where it left off: the shell has no settings page
// for it, and its Spaces are restored with Chrome's tabs (docs/bridge.md).
class ChromeBrowserMainExtraPartsDashi : public ChromeBrowserMainExtraParts {
 public:
  ChromeBrowserMainExtraPartsDashi();
  ChromeBrowserMainExtraPartsDashi(const ChromeBrowserMainExtraPartsDashi&) =
      delete;
  ChromeBrowserMainExtraPartsDashi& operator=(
      const ChromeBrowserMainExtraPartsDashi&) = delete;
  ~ChromeBrowserMainExtraPartsDashi() override;

  // ChromeBrowserMainExtraParts:
  void PostProfileInit(Profile* profile, bool is_initial_profile) override;
  void PostBrowserStart() override;
  void PostMainMessageLoopRun() override;

 private:
  std::unique_ptr<DashiBridge> bridge_;
  // Silent restored tabs (restored_tabs.h), made with the profile.
  std::unique_ptr<RestoredTabs> restored_tabs_;
};

}  // namespace dashi

#endif  // CHROME_BROWSER_DASHI_CHROME_BROWSER_MAIN_EXTRA_PARTS_DASHI_H_
