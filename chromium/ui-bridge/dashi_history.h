// Copyright 2026 Netko Labs. MIT License (Toasti's LICENSE).

#ifndef CHROME_BROWSER_DASHI_DASHI_HISTORY_H_
#define CHROME_BROWSER_DASHI_DASHI_HISTORY_H_

#include "base/memory/raw_ptr.h"
#include "base/memory/weak_ptr.h"
#include "base/task/cancelable_task_tracker.h"

class Profile;

namespace history {
class HistoryService;
}

namespace dashi {

class ShellLink;

namespace bridge {
struct Command;
}

// The profile's history for the shell (docs/bridge.md, "History"): answers
// its searches, forgets what it asks, and takes in another browser's pages.
class History {
 public:
  History(ShellLink* link, Profile* profile);
  History(const History&) = delete;
  History& operator=(const History&) = delete;
  ~History();

  // kHistory, kHistoryDelete, kHistoryClear and kHistoryImport.
  void Handle(const bridge::Command& command);

 private:
  void Query(history::HistoryService* history, const bridge::Command& command);
  void Forget(history::HistoryService* history, const bridge::Command& command);
  void Import(history::HistoryService* history, const bridge::Command& command);
  // `historyChanged`: the shell's lists are stale.
  void SendChanged();
  // `historyImported`: `added` of import `request`'s pages are in history.
  void SendImported(int request, int added);

  raw_ptr<ShellLink> link_;
  raw_ptr<Profile> profile_;
  base::CancelableTaskTracker tasks_;
  base::WeakPtrFactory<History> weak_factory_{this};
};

}  // namespace dashi

#endif  // CHROME_BROWSER_DASHI_DASHI_HISTORY_H_
