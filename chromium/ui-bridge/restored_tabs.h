// Copyright 2026 Netko Labs. MIT License (dashi-browser's LICENSE).

#ifndef CHROME_BROWSER_DASHI_RESTORED_TABS_H_
#define CHROME_BROWSER_DASHI_RESTORED_TABS_H_

#include "chrome/browser/ui/browser_tab_strip_tracker.h"
#include "chrome/browser/ui/browser_tab_strip_tracker_delegate.h"
#include "chrome/browser/ui/tabs/tab_strip_model_observer.h"
#include "third_party/blink/public/mojom/webpreferences/web_preferences.mojom-shared.h"

namespace content {
class WebContents;
}

namespace dashi {

// The autoplay policy for the pages in `contents`, given Chrome's own
// `policy`: a page that session restore brought back plays sound only once
// the person uses it (clicks or types in it), whatever Chrome would allow
// (a site's media engagement lets YouTube autoplay). The tab's next page
// that isn't the page itself redirecting gets Chrome's policy again. Hooked
// into ChromeContentBrowserClient (chromium/patches/toasti/0012-…).
blink::mojom::AutoplayPolicy AutoplayPolicyFor(
    content::WebContents* contents,
    blink::mojom::AutoplayPolicy policy);

// Holds autoplay in the tabs session restore adds (at start, and when the
// shell restarts Chrome with --restore-last-session). Made before the
// startup browser, so it sees the restored tabs as they are inserted, before
// any of them loads. Lives on the UI thread, while the bridge is on.
class RestoredTabs : public TabStripModelObserver,
                     public BrowserTabStripTrackerDelegate {
 public:
  RestoredTabs();
  RestoredTabs(const RestoredTabs&) = delete;
  RestoredTabs& operator=(const RestoredTabs&) = delete;
  ~RestoredTabs() override;

  // TabStripModelObserver:
  void OnTabStripModelChanged(TabStripModel* tab_strip_model,
                              const TabStripModelChange& change,
                              const TabStripSelectionChange& selection) override;

  // BrowserTabStripTrackerDelegate:
  bool ShouldTrackBrowser(BrowserWindowInterface* browser) override;

 private:
  BrowserTabStripTracker tracker_{this, this};
};

}  // namespace dashi

#endif  // CHROME_BROWSER_DASHI_RESTORED_TABS_H_
