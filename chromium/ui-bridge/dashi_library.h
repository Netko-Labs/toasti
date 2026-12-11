// Copyright 2026 Netko Labs. MIT License (dashi-browser's LICENSE).

#ifndef CHROME_BROWSER_DASHI_DASHI_LIBRARY_H_
#define CHROME_BROWSER_DASHI_DASHI_LIBRARY_H_

#include <memory>
#include <string>

#include "base/memory/raw_ptr.h"
#include "base/memory/weak_ptr.h"
#include "base/task/cancelable_task_tracker.h"
#include "base/time/time.h"
#include "components/prefs/pref_change_registrar.h"
#include "components/download/content/public/all_download_item_notifier.h"

class Profile;

namespace content {
class DownloadManager;
}

namespace dashi {

class DashiBridge;

namespace bridge {
struct Command;
}

// The profile's downloads and history for the shell (docs/bridge.md,
// "Downloads" and "History"): it tells the shell every download as it
// changes, does what the shell asks of one, and answers history queries.
// Chrome's own download bubble and history page aren't shown; the shell
// draws its own.
class Library : public download::AllDownloadItemNotifier::Observer {
 public:
  Library(DashiBridge* bridge, Profile* profile);
  Library(const Library&) = delete;
  Library& operator=(const Library&) = delete;
  ~Library() override;

  // kDownload, kHistory, kHistoryDelete, kHistoryClear and kClearData.
  void Handle(const bridge::Command& command);

  // download::AllDownloadItemNotifier::Observer:
  void OnManagerInitialized(content::DownloadManager* manager) override;
  void OnManagerGoingDown(content::DownloadManager* manager) override;
  void OnDownloadCreated(content::DownloadManager* manager,
                         download::DownloadItem* item) override;
  void OnDownloadUpdated(content::DownloadManager* manager,
                         download::DownloadItem* item) override;
  void OnDownloadRemoved(content::DownloadManager* manager,
                         download::DownloadItem* item) override;

 private:
  void DoDownload(const std::string& guid, const std::string& action);
  // Coalesces changes into one `downloads` message, at most four a second
  // while bytes arrive.
  void ScheduleDownloads();
  void SendDownloads();
  void QueryHistory(const bridge::Command& command);
  void ClearData(const bridge::Command& command);
  // Where downloads go, and whether a policy decides it: sent on
  // connecting and whenever it changes.
  void SendDownloadFolder();
  void SetDownloadFolder(const base::FilePath& folder);

  raw_ptr<DashiBridge> bridge_;
  raw_ptr<Profile> profile_;
  raw_ptr<content::DownloadManager> manager_;
  std::unique_ptr<download::AllDownloadItemNotifier> notifier_;
  bool downloads_scheduled_ = false;
  base::TimeTicks downloads_sent_;
  base::CancelableTaskTracker history_tasks_;
  PrefChangeRegistrar prefs_;
  base::WeakPtrFactory<Library> weak_factory_{this};
};

}  // namespace dashi

#endif  // CHROME_BROWSER_DASHI_DASHI_LIBRARY_H_
