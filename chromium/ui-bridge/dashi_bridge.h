// Copyright 2026 Netko Labs. MIT License (Toasti's LICENSE).

#ifndef CHROME_BROWSER_DASHI_DASHI_BRIDGE_H_
#define CHROME_BROWSER_DASHI_DASHI_BRIDGE_H_

#include <map>
#include <memory>
#include <optional>
#include <string>

#include "base/files/file_descriptor_watcher_posix.h"
#include "base/files/file_path.h"
#include "base/files/scoped_file.h"
#include "base/memory/raw_ptr.h"
#include "base/memory/weak_ptr.h"
#include "base/scoped_multi_source_observation.h"
#include "base/scoped_observation.h"
#include "chrome/browser/dashi/dashi_bridge_messages.h"
#include "chrome/browser/dashi/dashi_link.h"
#include "chrome/browser/dashi/dashi_panes.h"
#include "chrome/browser/resource_coordinator/lifecycle_unit_observer.h"
#include "chrome/browser/resource_coordinator/tab_lifecycle_unit_source.h"
#include "chrome/browser/ui/browser_tab_strip_tracker.h"
#include "chrome/browser/ui/browser_tab_strip_tracker_delegate.h"
#include "chrome/browser/ui/browser_window/public/browser_collection_observer.h"
#include "chrome/browser/ui/browser_window/public/global_browser_collection.h"
#include "chrome/browser/ui/tabs/tab_strip_model_observer.h"
#include "components/find_in_page/find_result_observer.h"
#include "components/find_in_page/find_tab_helper.h"

class Profile;
class TabStripModel;

namespace base {
class DictValue;
}

namespace content {
class WebContents;
}

namespace dashi {

class Bookmarks;
class ReadingList;
class Extensions;
class Languages;
class Library;
class Printing;
class ShellUi;
class SiteControls;

// Chrome's end of the bridge to the Metal shell: tells it every window's
// tabs whenever one changes, and does what it asks (go, back, close, …).
// Chrome's own tab strip and toolbar aren't shown (patch 0002);
// the shell draws them. Lives on the UI thread.
class DashiBridge : public TabStripModelObserver,
                    public BrowserTabStripTrackerDelegate,
                    public find_in_page::FindResultObserver,
                    public resource_coordinator::LifecycleUnitObserver,
                    public BrowserCollectionObserver,
                    public ShellLink {
 public:
  // Connects to the shell at `socket`; does nothing more if it can't.
  explicit DashiBridge(const base::FilePath& socket);
  DashiBridge(const DashiBridge&) = delete;
  DashiBridge& operator=(const DashiBridge&) = delete;
  ~DashiBridge() override;

  // TabStripModelObserver:
  void OnTabStripModelChanged(TabStripModel* tab_strip_model,
                              const TabStripModelChange& change,
                              const TabStripSelectionChange& selection) override;
  void OnTabChangedAt(tabs::TabInterface* tab,
                      TabChangeType change_type) override;
  // A split Chrome made from a link becomes a Glance (`Panes`).
  void OnSplitTabChanged(const SplitTabChange& change) override;

  // BrowserCollectionObserver: the window with the keys is `focused`.
  void OnBrowserActivated(BrowserWindowInterface* browser) override;

  // The shell's id for `contents`: its SessionID.
  static int32_t TabId(content::WebContents* contents);
  // Split view and Glance, for the link menu (`ShellUi`).
  Panes& panes() { return panes_; }

  // ShellLink:
  bool connected() const override;
  void WriteMessage(base::DictValue message) override;

  // BrowserTabStripTrackerDelegate:
  bool ShouldTrackBrowser(BrowserWindowInterface* browser) override;

  // find_in_page::FindResultObserver:
  void OnFindResultAvailable(content::WebContents* web_contents) override;
  void OnFindTabHelperDestroyed(find_in_page::FindTabHelper* helper) override;

  // resource_coordinator::LifecycleUnitObserver: a tab discarded, frozen or
  // woken (its `sleep`).
  void OnLifecycleUnitStateChanged(
      resource_coordinator::LifecycleUnit* lifecycle_unit,
      resource_coordinator::LifecycleUnitState last_state) override;

 private:
  struct Found {
    raw_ptr<TabStripModel> model;
    int index;
    raw_ptr<content::WebContents> contents;
  };

  class TabWatcher;

  void OnReadable();
  void OnWritable();
  void Write(std::string bytes);
  void Flush();
  void Disconnect();
  // Coalesces changes into one `tabs` message per task.
  void ScheduleTabs();
  void SendTabs();
  // The tab's watcher (its favicon and load progress), made on first use.
  TabWatcher& WatcherFor(content::WebContents* contents);
  // The shell shows one window: tabs that land in another normal window of
  // the same profile (Ctrl+N, a restored second window) move into the first.
  void ScheduleAdopt();
  void AdoptStrayTabs();
  void Handle(const bridge::Command& command);
  std::optional<Found> FindTab(int32_t id);
  // Whether `contents` is in the main window (not a pane's or a glance's).
  bool IsMainWindow(content::WebContents* contents) const;

  base::ScopedFD fd_;
  // Menus, popups, dialogs and prompts, drawn by the shell.
  std::unique_ptr<ShellUi> ui_;
  // Downloads and history.
  std::unique_ptr<Library> library_;
  std::unique_ptr<Bookmarks> bookmarks_;
  std::unique_ptr<ReadingList> reading_list_;
  std::unique_ptr<Extensions> extensions_;
  std::unique_ptr<Languages> languages_;
  std::unique_ptr<Printing> printing_;  // null without print preview
  // The profile the Library, bookmarks, extensions and languages are of.
  raw_ptr<Profile> library_profile_ = nullptr;
  // The page's site: its connection, permissions and data.
  std::unique_ptr<SiteControls> site_;
  // Split view and Glance: the windows beside and over the main one.
  Panes panes_;
  std::unique_ptr<base::FileDescriptorWatcher::Controller> read_watch_;
  std::unique_ptr<base::FileDescriptorWatcher::Controller> write_watch_;
  std::string read_buffer_;
  std::string write_buffer_;
  bool tabs_scheduled_ = false;
  bool adopt_scheduled_ = false;
  std::map<content::WebContents*, std::unique_ptr<TabWatcher>> watchers_;
  // The tabs find in page ran in, for their results.
  base::ScopedMultiSourceObservation<find_in_page::FindTabHelper,
                                     find_in_page::FindResultObserver>
      finding_{this};
  BrowserTabStripTracker tracker_{this, this};
  base::ScopedObservation<resource_coordinator::TabLifecycleUnitSource,
                          resource_coordinator::LifecycleUnitObserver>
      lifecycles_{this};
  base::ScopedObservation<BrowserCollection, BrowserCollectionObserver>
      activations_{this};
  base::WeakPtrFactory<DashiBridge> weak_factory_{this};
};

}  // namespace dashi

#endif  // CHROME_BROWSER_DASHI_DASHI_BRIDGE_H_
