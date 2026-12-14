// Copyright 2026 Netko Labs. MIT License (dashi-browser's LICENSE).

#include "chrome/browser/dashi/dashi_reading_list.h"

#include <string>
#include <utility>
#include <vector>

#include "base/functional/bind.h"
#include "base/location.h"
#include "base/logging.h"
#include "base/strings/utf_string_conversions.h"
#include "base/task/single_thread_task_runner.h"
#include "chrome/browser/dashi/dashi_bridge.h"
#include "chrome/browser/dashi/dashi_bridge_messages.h"
#include "chrome/browser/profiles/profile.h"
#include "chrome/browser/reading_list/reading_list_model_factory.h"
#include "components/reading_list/core/reading_list_entry.h"

namespace dashi {

namespace {

// The entry's times are microseconds since the Unix epoch.
double Ms(int64_t micros) {
  return static_cast<double>(micros) / 1000.0;
}

}  // namespace

ReadingList::ReadingList(DashiBridge* bridge, Profile* profile)
    : bridge_(bridge),
      model_(ReadingListModelFactory::GetForBrowserContext(profile)) {
  if (!model_) {
    return;
  }
  // Calls ReadingListModelLoaded at once when it is loaded already.
  observation_.Observe(model_.get());
}

ReadingList::~ReadingList() = default;

void ReadingList::ReadingListModelLoaded(const ReadingListModel* model) {
  Schedule();
}

void ReadingList::ReadingListModelCompletedBatchUpdates(
    const ReadingListModel* model) {
  Schedule();
}

void ReadingList::ReadingListDidApplyChanges(ReadingListModel* model) {
  Schedule();
}

void ReadingList::ReadingListModelBeingShutdown(
    const ReadingListModel* model) {
  observation_.Reset();
  model_ = nullptr;
}

void ReadingList::Schedule() {
  if (scheduled_ || !model_ || !model_->loaded()) {
    return;
  }
  scheduled_ = true;
  base::SingleThreadTaskRunner::GetCurrentDefault()->PostTask(
      FROM_HERE,
      base::BindOnce(&ReadingList::Send, weak_factory_.GetWeakPtr()));
}

void ReadingList::Send() {
  scheduled_ = false;
  if (!model_ || !model_->loaded() || !bridge_->connected()) {
    return;
  }
  // A batch (sync) reports its end, which sends again.
  if (model_->IsPerformingBatchUpdates()) {
    return;
  }
  std::vector<bridge::ReadingListItem> items;
  for (const GURL& url : model_->GetKeys()) {
    scoped_refptr<const ReadingListEntry> entry = model_->GetEntryByURL(url);
    if (!entry) {
      continue;
    }
    items.push_back({.url = entry->URL().spec(),
                     .title = entry->Title(),
                     .read = entry->IsRead(),
                     .added = Ms(entry->CreationTime()),
                     .updated = Ms(entry->UpdateTime())});
  }
  bridge_->WriteMessage(bridge::ReadingListMessage(std::move(items)));
}

void ReadingList::Handle(const bridge::Command& command) {
  if (!model_ || !model_->loaded()) {
    LOG(WARNING) << "Toasti bridge: the reading list isn't loaded yet";
    return;
  }
  switch (command.kind) {
    case bridge::CommandKind::kReadingListAdd:
      if (!model_->IsUrlSupported(command.url)) {
        return;
      }
      // Already there: it stays as it is (read or not), as Chrome's
      // "Add to reading list" leaves it.
      if (model_->GetEntryByURL(command.url)) {
        return;
      }
      model_->AddOrReplaceEntry(
          command.url,
          command.title.empty() ? command.url.spec()
                                : base::UTF16ToUTF8(command.title),
          reading_list::ADDED_VIA_CURRENT_APP,
          /*estimated_read_time=*/std::nullopt,
          /*creation_time=*/std::nullopt);
      return;
    case bridge::CommandKind::kReadingListRemove:
      model_->RemoveEntryByURL(command.url, FROM_HERE);
      return;
    case bridge::CommandKind::kReadingListRead:
      model_->SetReadStatusIfExists(command.url, command.enabled);
      return;
    default:
      return;
  }
}

}  // namespace dashi
