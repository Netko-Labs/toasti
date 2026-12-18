// Copyright 2026 Netko Labs. MIT License (dashi-browser's LICENSE).

#ifndef CHROME_BROWSER_DASHI_DASHI_READING_LIST_H_
#define CHROME_BROWSER_DASHI_DASHI_READING_LIST_H_

#include "base/memory/raw_ptr.h"
#include "base/memory/weak_ptr.h"
#include "base/scoped_observation.h"
#include "components/reading_list/core/reading_list_model.h"
#include "components/reading_list/core/reading_list_model_observer.h"

class Profile;

namespace dashi {

class DashiBridge;

namespace bridge {
struct Command;
}

// The profile's reading list for the shell's "Read later" (docs/bridge.md,
// "Reading list"): Chrome's own `ReadingListModel`, the one its side panel
// edits, sent whole to the shell once loaded and after every change,
// coalesced to one message per task; and the shell's adds, removals and
// read marks done in it. Lives with the bridge, on the UI thread.
class ReadingList : public ReadingListModelObserver {
 public:
  ReadingList(DashiBridge* bridge, Profile* profile);
  ReadingList(const ReadingList&) = delete;
  ReadingList& operator=(const ReadingList&) = delete;
  ~ReadingList() override;

  // kReadingListAdd, kReadingListRemove and kReadingListRead.
  void Handle(const bridge::Command& command);

  // ReadingListModelObserver:
  void ReadingListModelLoaded(const ReadingListModel* model) override;
  void ReadingListModelCompletedBatchUpdates(
      const ReadingListModel* model) override;
  void ReadingListModelBeingShutdown(const ReadingListModel* model) override;
  void ReadingListDidApplyChanges(ReadingListModel* model) override;

 private:
  void Schedule();
  void Send();

  raw_ptr<DashiBridge> bridge_;
  raw_ptr<ReadingListModel> model_;
  bool scheduled_ = false;
  base::ScopedObservation<ReadingListModel, ReadingListModelObserver>
      observation_{this};
  base::WeakPtrFactory<ReadingList> weak_factory_{this};
};

}  // namespace dashi

#endif  // CHROME_BROWSER_DASHI_DASHI_READING_LIST_H_
