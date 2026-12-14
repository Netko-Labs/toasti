// Copyright 2026 Netko Labs. MIT License (dashi-browser's LICENSE).

#ifndef CHROME_BROWSER_DASHI_DASHI_PANES_H_
#define CHROME_BROWSER_DASHI_DASHI_PANES_H_

#include <map>
#include <string>

#include "base/memory/weak_ptr.h"
#include "chrome/browser/dashi/dashi_bridge_messages.h"
#include "components/sessions/core/session_id.h"
#include "url/gurl.h"

class BrowserWindowInterface;
class TabStripModel;
struct SplitTabChange;

namespace content {
class WebContents;
}

namespace dashi {

// Split view and Glance (docs/bridge.md, "Split view and Glance"): every
// page the shell shows is a Chrome window of its own, shown in an embed of
// its own. The main window holds the tabs; a pane window holds one tab shown
// beside it, a glance window one tab shown over it. Lives on the UI thread.
class Panes {
 public:
  enum class Role { kMain, kPane, kGlance };

  Panes();
  Panes(const Panes&) = delete;
  Panes& operator=(const Panes&) = delete;
  ~Panes();

  // The window the page area shows: the first normal window that isn't a
  // pane or a glance. Null while there is none.
  BrowserWindowInterface* Home() const;
  Role RoleOf(const BrowserWindowInterface* browser) const;
  // What the shell is told of `browser`, for `tabs`' `windows`.
  bridge::Window Describe(BrowserWindowInterface* browser) const;

  // Shows `contents` (in `model` at `index`) in a new pane window, or makes
  // its glance window a pane. Its main window keeps at least one tab.
  void Pane(TabStripModel* model, int index);
  // Moves `contents` back into the main window, at the end; shown there
  // with `activate`. Its window closes once empty.
  void Unpane(TabStripModel* model, int index, bool activate);
  // Opens `url` in a new glance window, as a link from `opener` (or none).
  void Glance(const GURL& url, content::WebContents* opener);
  // Opens `url` in a new pane window, as a link from `opener` (the link
  // menu's "Open in split").
  void PaneLink(const GURL& url, content::WebContents* opener);
  // Chrome made a split of two tabs (Ctrl+⌥-click, or ⌥-click with
  // DashiAltClickGlance): the new one becomes a Glance instead.
  void OnSplitAdded(const SplitTabChange& change);

 private:
  // A new window for `role`, of `profile_of`'s profile, not yet shown.
  BrowserWindowInterface* NewWindow(BrowserWindowInterface* profile_of,
                                    Role role);
  // Moves the tab at `index` of `model` into `to` and shows `to`.
  void MoveInto(TabStripModel* model, int index, BrowserWindowInterface* to);
  void GlanceTab(SessionID tab);
  // Opens `url` in a new window for `role`, as a link from `opener`.
  void OpenLink(const GURL& url, content::WebContents* opener, Role role);

  // By window: the ones made here. Gone windows' ids are never reused.
  std::map<SessionID, Role> roles_;
  base::WeakPtrFactory<Panes> weak_factory_{this};
};

}  // namespace dashi

#endif  // CHROME_BROWSER_DASHI_DASHI_PANES_H_
