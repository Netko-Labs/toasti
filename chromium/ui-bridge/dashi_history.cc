// Copyright 2026 Netko Labs. MIT License (Toasti's LICENSE).

#include "chrome/browser/dashi/dashi_history.h"

#include <memory>
#include <optional>
#include <set>
#include <utility>
#include <vector>

#include "base/functional/bind.h"
#include "base/functional/callback.h"
#include "base/location.h"
#include "base/strings/utf_string_conversions.h"
#include "base/task/single_thread_task_runner.h"
#include "base/time/time.h"
#include "base/values.h"
#include "chrome/browser/dashi/dashi_bridge_messages.h"
#include "chrome/browser/dashi/dashi_link.h"
#include "chrome/browser/history/history_service_factory.h"
#include "chrome/browser/profiles/profile.h"
#include "components/history/core/browser/history_database.h"
#include "components/history/core/browser/history_db_task.h"
#include "components/history/core/browser/history_service.h"
#include "components/history/core/browser/history_types.h"
#include "components/history/core/browser/url_row.h"
#include "components/keyed_service/core/service_access_type.h"

namespace dashi {

namespace {

// One answer's addresses and titles stop here: an address may be 2 MiB, and
// the shell asks for the rest with `before`.
constexpr size_t kMaxResultBytes = 4 << 20;

double Ms(base::Time time) {
  return time.is_null() ? 0 : time.InMillisecondsFSinceUnixEpoch();
}

base::Time TimeOf(double ms) {
  return ms <= 0 ? base::Time()
                 : base::Time::FromMillisecondsSinceUnixEpoch(ms);
}

// Counts how many of an import's pages history holds. Chrome drops visits
// past its 90 days and stops at a failed write, and reports neither. Queued
// after the import on the same sequence, so it sees the result.
class CountPages : public history::HistoryDBTask {
 public:
  CountPages(history::URLRows rows, base::OnceCallback<void(int)> done)
      : rows_(std::move(rows)), done_(std::move(done)) {}
  // Without a database the task goes unrun: the shell still gets its answer.
  ~CountPages() override {
    if (done_) {
      std::move(done_).Run(0);
    }
  }

  bool RunOnDBThread(history::HistoryBackend* backend,
                     history::HistoryDatabase* db) override {
    for (const history::URLRow& row : rows_) {
      if (db->GetRowForURL(row.url(), nullptr)) {
        ++found_;
      }
    }
    return true;
  }

  void DoneRunOnMainThread() override { std::move(done_).Run(found_); }

 private:
  const history::URLRows rows_;
  base::OnceCallback<void(int)> done_;
  int found_ = 0;
};

}  // namespace

History::History(ShellLink* link, Profile* profile)
    : link_(link), profile_(profile) {}

History::~History() = default;

void History::SendChanged() {
  if (link_->connected()) {
    link_->WriteMessage(base::DictValue().Set("type", "historyChanged"));
  }
}

void History::SendImported(int request, int added) {
  if (request != 0 && link_->connected()) {
    link_->WriteMessage(base::DictValue()
                            .Set("type", "historyImported")
                            .Set("request", request)
                            .Set("added", added));
  }
}

void History::Query(history::HistoryService* history,
                    const bridge::Command& command) {
  history::QueryOptions options;
  options.max_count = command.max;
  options.end_time = TimeOf(command.before);
  // Typed text finds each page once; the history view lists each page
  // once a day, as Chrome's own does.
  options.duplicate_policy =
      command.text.empty() ? history::QueryOptions::REMOVE_DUPLICATES_PER_DAY
                           : history::QueryOptions::REMOVE_ALL_DUPLICATES;
  history->QueryHistory(
      command.text, options,
      base::BindOnce(
          [](base::WeakPtr<History> self, int32_t request,
             history::QueryResults results) {
            if (!self || !self->link_->connected()) {
              return;
            }
            base::ListValue entries;
            size_t bytes = 0;
            bool end = !results.has_more_results();
            for (const history::URLResult& result : results) {
              std::string title = base::UTF16ToUTF8(result.title());
              bytes += result.url().spec().size() + title.size();
              if (bytes > kMaxResultBytes && !entries.empty()) {
                end = false;
                break;
              }
              entries.Append(base::DictValue()
                                 .Set("url", result.url().spec())
                                 .Set("title", std::move(title))
                                 .Set("time", Ms(result.visit_time())));
            }
            self->link_->WriteMessage(base::DictValue()
                                          .Set("type", "historyResults")
                                          .Set("request", request)
                                          .Set("entries", std::move(entries))
                                          .Set("end", end));
          },
          weak_factory_.GetWeakPtr(), command.request),
      &tasks_);
}

void History::Forget(history::HistoryService* history,
                     const bridge::Command& command) {
  auto done = base::BindOnce(&History::SendChanged, weak_factory_.GetWeakPtr());
  if (command.kind == bridge::CommandKind::kHistoryDelete) {
    // Every visit to each page, as the history page's "Remove" does.
    history->DeleteURLs(command.urls);
    base::SingleThreadTaskRunner::GetCurrentDefault()->PostTask(
        FROM_HERE, std::move(done));
    return;
  }
  history->ExpireHistoryBetween(
      // Null times leave that end open.
      std::set<GURL>(), std::nullopt, TimeOf(command.from), TimeOf(command.to),
      /*user_initiated=*/true, std::move(done), &tasks_);
}

void History::Import(history::HistoryService* history,
                     const bridge::Command& command) {
  if (command.history.empty()) {
    return SendImported(command.request, 0);
  }
  // As Chrome's own importer writes it (ProfileWriter::AddHistoryPage):
  // each page with its visit count, typed count and last visit, marked
  // as imported so it is never synced as the person's browsing.
  history::URLRows rows;
  rows.reserve(command.history.size());
  for (const bridge::HistoryItem& item : command.history) {
    history::URLRow row(item.url);
    row.set_title(item.title);
    row.set_visit_count(item.visits);
    row.set_typed_count(item.typed);
    row.set_last_visit(base::Time::FromMillisecondsSinceUnixEpoch(item.last));
    rows.push_back(std::move(row));
  }
  const bool firefox = command.source == "firefox" || command.source == "zen";
  history->AddPagesWithDetails(rows,
                               firefox ? history::SOURCE_FIREFOX_IMPORTED
                                       : history::SOURCE_OS_MIGRATION_IMPORTED);
  if (command.request != 0) {
    history->ScheduleDBTask(
        FROM_HERE,
        std::make_unique<CountPages>(
            std::move(rows),
            base::BindOnce(&History::SendImported, weak_factory_.GetWeakPtr(),
                           command.request)),
        &tasks_);
  }
  SendChanged();
}

void History::Handle(const bridge::Command& command) {
  history::HistoryService* history = HistoryServiceFactory::GetForProfile(
      profile_, ServiceAccessType::EXPLICIT_ACCESS);
  if (!history) {
    if (command.kind == bridge::CommandKind::kHistoryImport) {
      SendImported(command.request, 0);
    }
    return;
  }
  switch (command.kind) {
    case bridge::CommandKind::kHistory:
      return Query(history, command);
    case bridge::CommandKind::kHistoryDelete:
    case bridge::CommandKind::kHistoryClear:
      return Forget(history, command);
    case bridge::CommandKind::kHistoryImport:
      return Import(history, command);
    default:
      return;
  }
}

}  // namespace dashi
