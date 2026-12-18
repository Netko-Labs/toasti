// Copyright 2026 Netko Labs. MIT License (dashi-browser's LICENSE).

#include "chrome/browser/dashi/dashi_library.h"

#include <algorithm>
#include <set>
#include <utility>
#include <vector>

#include "base/containers/fixed_flat_map.h"
#include "base/files/file_path.h"
#include "base/functional/bind.h"
#include "base/strings/utf_string_conversions.h"
#include "base/task/single_thread_task_runner.h"
#include "base/values.h"
#include "chrome/browser/dashi/dashi_bridge.h"
#include "chrome/browser/dashi/dashi_bridge_messages.h"
#include "chrome/browser/browsing_data/chrome_browsing_data_remover_constants.h"
#include "chrome/browser/download/download_commands.h"
#include "chrome/browser/download/download_item_model.h"
#include "chrome/browser/download/download_prefs.h"
#include "chrome/browser/history/history_service_factory.h"
#include "chrome/browser/profiles/profile.h"
#include "chrome/common/pref_names.h"
#include "components/prefs/pref_service.h"
#include "components/browsing_data/core/browsing_data_utils.h"
#include "components/download/public/common/download_item.h"
#include "components/history/core/browser/history_service.h"
#include "components/history/core/browser/history_types.h"
#include "components/history/core/browser/url_row.h"
#include "components/keyed_service/core/service_access_type.h"
#include "content/public/browser/browsing_data_remover.h"
#include "content/public/browser/download_manager.h"

namespace dashi {

namespace {

// The shell lists this many, newest first.
constexpr size_t kMaxDownloads = 100;
// Between two `downloads` messages while bytes arrive.
constexpr base::TimeDelta kDownloadsEvery = base::Milliseconds(250);

const char* StateOf(const download::DownloadItem& item) {
  switch (item.GetState()) {
    case download::DownloadItem::IN_PROGRESS:
      return "progress";
    case download::DownloadItem::COMPLETE:
      return "complete";
    case download::DownloadItem::CANCELLED:
      return "cancelled";
    case download::DownloadItem::INTERRUPTED:
    case download::DownloadItem::MAX_DOWNLOAD_STATE:
      return "interrupted";
  }
  return "interrupted";
}

double Ms(base::Time time) {
  return time.is_null() ? 0 : time.InMillisecondsFSinceUnixEpoch();
}

base::Time TimeOf(double ms) {
  return ms <= 0 ? base::Time() : base::Time::FromMillisecondsSinceUnixEpoch(ms);
}

}  // namespace

namespace {

// Watches one removal and runs `done` when it ends, then goes. It isn't
// the Library's: a removal still running as the profile goes leaves it.
class RemovalDone : public content::BrowsingDataRemover::Observer {
 public:
  RemovalDone(content::BrowsingDataRemover* remover, base::OnceClosure done)
      : remover_(remover), done_(std::move(done)) {
    remover_->AddObserver(this);
  }

  void OnBrowsingDataRemoverDone(uint64_t failed_data_types) override {
    remover_->RemoveObserver(this);
    std::move(done_).Run();
    delete this;
  }

 private:
  raw_ptr<content::BrowsingDataRemover> remover_;
  base::OnceClosure done_;
};

}  // namespace

Library::Library(DashiBridge* bridge, Profile* profile)
    : bridge_(bridge), profile_(profile) {
  manager_ = profile->GetDownloadManager();
  if (manager_) {
    notifier_ =
        std::make_unique<download::AllDownloadItemNotifier>(manager_, this);
  }
  prefs_.Init(profile->GetPrefs());
  prefs_.Add(prefs::kDownloadDefaultDirectory,
             base::BindRepeating(&Library::SendDownloadFolder,
                                 base::Unretained(this)));
  prefs_.Add(prefs::kPromptForDownload,
             base::BindRepeating(&Library::SendDownloadFolder,
                                 base::Unretained(this)));
  SendDownloadFolder();
  ScheduleDownloads();
}

void Library::SendDownloadFolder() {
  DownloadPrefs* prefs = DownloadPrefs::FromBrowserContext(profile_);
  if (!prefs || !bridge_->connected()) {
    return;
  }
  bridge_->WriteMessage(
      base::DictValue()
          .Set("type", "downloadFolder")
          .Set("path", prefs->DownloadPath().AsUTF8Unsafe())
          .Set("managed", prefs->IsDownloadPathManaged())
          // Chrome asks where to save each download (its file chooser, which
          // the shell doesn't draw yet: the desktop's).
          .Set("ask", prefs->PromptForDownload())
          .Set("askManaged", profile_->GetPrefs()->IsManagedPreference(
                                 prefs::kPromptForDownload)));
}

void Library::SetDownloadFolder(const base::FilePath& folder) {
  DownloadPrefs* prefs = DownloadPrefs::FromBrowserContext(profile_);
  if (!prefs || prefs->IsDownloadPathManaged()) {
    SendDownloadFolder();  // the shell shows what stays
    return;
  }
  // Downloads and saved pages and images both go there, as Chrome's own
  // setting does. The pref's observer tells the shell.
  prefs->SetDownloadPath(folder);
  prefs->SetSaveFilePath(folder);
}

Library::~Library() = default;

void Library::OnManagerInitialized(content::DownloadManager* manager) {
  ScheduleDownloads();
}

void Library::OnManagerGoingDown(content::DownloadManager* manager) {
  notifier_.reset();
  manager_ = nullptr;
}

void Library::OnDownloadCreated(content::DownloadManager* manager,
                                download::DownloadItem* item) {
  ScheduleDownloads();
}

void Library::OnDownloadUpdated(content::DownloadManager* manager,
                                download::DownloadItem* item) {
  ScheduleDownloads();
}

void Library::OnDownloadRemoved(content::DownloadManager* manager,
                                download::DownloadItem* item) {
  ScheduleDownloads();
}

void Library::ScheduleDownloads() {
  if (downloads_scheduled_) {
    return;
  }
  downloads_scheduled_ = true;
  base::TimeDelta wait = std::max(
      base::TimeDelta(), kDownloadsEvery - (base::TimeTicks::Now() - downloads_sent_));
  base::SingleThreadTaskRunner::GetCurrentDefault()->PostDelayedTask(
      FROM_HERE,
      base::BindOnce(&Library::SendDownloads, weak_factory_.GetWeakPtr()),
      wait);
}

void Library::SendDownloads() {
  downloads_scheduled_ = false;
  downloads_sent_ = base::TimeTicks::Now();
  if (!manager_ || !bridge_->connected()) {
    return;
  }
  content::DownloadManager::DownloadVector all;
  manager_->GetAllDownloads(&all);
  std::vector<download::DownloadItem*> items;
  for (download::DownloadItem* item : all) {
    // Saved pages' parts, extensions' and the like aren't the person's.
    if (!item->IsTemporary() && !item->IsTransient()) {
      items.push_back(item);
    }
  }
  std::sort(items.begin(), items.end(), [](auto* a, auto* b) {
    return a->GetStartTime() > b->GetStartTime();
  });
  if (items.size() > kMaxDownloads) {
    items.resize(kMaxDownloads);
  }
  base::ListValue list;
  for (download::DownloadItem* item : items) {
    DownloadItemModel model(item);
    const char* danger = model.IsMalicious()  ? "malicious"
                         : model.IsDangerous() ? "warn"
                                               : "";
    list.Append(
        base::DictValue()
            .Set("id", item->GetGuid())
            .Set("url", item->GetURL().spec())
            .Set("name", item->GetFileNameToReportUser().AsUTF8Unsafe())
            .Set("path", item->GetTargetFilePath().AsUTF8Unsafe())
            .Set("received", static_cast<double>(item->GetReceivedBytes()))
            .Set("total", static_cast<double>(std::max<int64_t>(
                              0, item->GetTotalBytes())))
            .Set("speed", static_cast<double>(item->CurrentSpeed()))
            .Set("state", StateOf(*item))
            .Set("paused", item->IsPaused())
            .Set("canResume", item->CanResume())
            .Set("danger", danger)
            .Set("removed", item->GetFileExternallyRemoved())
            .Set("started", Ms(item->GetStartTime())));
  }
  bridge_->WriteMessage(base::DictValue()
                            .Set("type", "downloads")
                            .Set("downloads", std::move(list)));
}

void Library::DoDownload(const std::string& guid, const std::string& action) {
  if (!manager_) {
    return;
  }
  download::DownloadItem* item = manager_->GetDownloadByGuid(guid);
  if (!item) {
    return;
  }
  if (action == "remove") {
    // Forgets it; the file stays.
    item->Remove();
    return;
  }
  static constexpr auto kCommands =
      base::MakeFixedFlatMap<std::string_view, DownloadCommands::Command>({
          {"open", DownloadCommands::OPEN_WHEN_COMPLETE},
          {"show", DownloadCommands::SHOW_IN_FOLDER},
          {"cancel", DownloadCommands::CANCEL},
          {"pause", DownloadCommands::PAUSE},
          {"resume", DownloadCommands::RESUME},
          {"retry", DownloadCommands::RETRY},
          {"keep", DownloadCommands::KEEP},
          {"discard", DownloadCommands::DISCARD},
      });
  auto command = kCommands.find(action);
  if (command == kCommands.end()) {
    return;
  }
  // As Chrome's own download UI does it: its model and commands.
  DownloadItemModel model(item);
  DownloadCommands commands(model.GetWeakPtr());
  if (command->second == DownloadCommands::RETRY ||
      commands.IsCommandEnabled(command->second)) {
    commands.ExecuteCommand(command->second);
  }
}

void Library::QueryHistory(const bridge::Command& command) {
  history::HistoryService* history = HistoryServiceFactory::GetForProfile(
      profile_, ServiceAccessType::EXPLICIT_ACCESS);
  if (!history) {
    return;
  }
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
          [](base::WeakPtr<Library> self, int32_t request,
             history::QueryResults results) {
            if (!self || !self->bridge_->connected()) {
              return;
            }
            base::ListValue entries;
            for (const history::URLResult& result : results) {
              entries.Append(base::DictValue()
                                 .Set("url", result.url().spec())
                                 .Set("title", base::UTF16ToUTF8(result.title()))
                                 .Set("time", Ms(result.visit_time())));
            }
            self->bridge_->WriteMessage(
                base::DictValue()
                    .Set("type", "historyResults")
                    .Set("request", request)
                    .Set("entries", std::move(entries))
                    .Set("end", results.reached_beginning()));
          },
          weak_factory_.GetWeakPtr(), command.request),
      &history_tasks_);
}

void Library::ClearData(const bridge::Command& command) {
  // As Chrome's "Clear browsing data": its data types and time periods.
  uint64_t mask = 0;
  for (const std::string& what : command.clear) {
    if (what == "history") {
      mask |= chrome_browsing_data_remover::DATA_TYPE_HISTORY;
    } else if (what == "cookies") {
      mask |= chrome_browsing_data_remover::DATA_TYPE_SITE_DATA;
    } else if (what == "cache") {
      mask |= content::BrowsingDataRemover::DATA_TYPE_CACHE;
    }
  }
  static constexpr auto kPeriods =
      base::MakeFixedFlatMap<std::string_view, browsing_data::TimePeriod>({
          {"hour", browsing_data::TimePeriod::LAST_HOUR},
          {"day", browsing_data::TimePeriod::LAST_DAY},
          {"week", browsing_data::TimePeriod::LAST_WEEK},
          {"all", browsing_data::TimePeriod::ALL_TIME},
      });
  auto period = kPeriods.find(command.since);
  if (!mask || period == kPeriods.end()) {
    return;
  }
  content::BrowsingDataRemover* remover = profile_->GetBrowsingDataRemover();
  const bool history =
      (mask & chrome_browsing_data_remover::DATA_TYPE_HISTORY) != 0;
  // Owns itself until the removal ends.
  auto* done = new RemovalDone(
      remover, base::BindOnce(
                   [](base::WeakPtr<Library> self, bool history) {
                     if (history && self && self->bridge_->connected()) {
                       self->bridge_->WriteMessage(
                           base::DictValue().Set("type", "historyChanged"));
                     }
                   },
                   weak_factory_.GetWeakPtr(), history));
  remover->RemoveAndReply(
      browsing_data::CalculateBeginDeleteTime(period->second),
      browsing_data::CalculateEndDeleteTime(period->second), mask,
      content::BrowsingDataRemover::ORIGIN_TYPE_UNPROTECTED_WEB, done);
}

void Library::Handle(const bridge::Command& command) {
  switch (command.kind) {
    case bridge::CommandKind::kDownloadFolder:
      SetDownloadFolder(command.folder);
      return;
    case bridge::CommandKind::kDownloadAsk:
      // As Chrome's own setting; a policy's value stays, and is said again.
      // A change is sent by the pref's observer.
      if (profile_->GetPrefs()->IsManagedPreference(
              prefs::kPromptForDownload)) {
        SendDownloadFolder();
      } else {
        profile_->GetPrefs()->SetBoolean(prefs::kPromptForDownload,
                                         command.enabled);
      }
      return;
    case bridge::CommandKind::kClearData:
      ClearData(command);
      return;
    case bridge::CommandKind::kDownload:
      DoDownload(command.download, command.action);
      return;
    case bridge::CommandKind::kHistory:
      QueryHistory(command);
      return;
    case bridge::CommandKind::kHistoryImport: {
      // As Chrome's own importer writes it (ProfileWriter::AddHistoryPage):
      // each page with its visit count, typed count and last visit, marked
      // as imported so it is never synced as the person's browsing.
      history::HistoryService* history = HistoryServiceFactory::GetForProfile(
          profile_, ServiceAccessType::EXPLICIT_ACCESS);
      if (!history || command.history.empty()) {
        return;
      }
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
      history->AddPagesWithDetails(
          rows, firefox ? history::SOURCE_FIREFOX_IMPORTED
                        : history::SOURCE_OS_MIGRATION_IMPORTED);
      if (bridge_->connected()) {
        bridge_->WriteMessage(base::DictValue().Set("type", "historyChanged"));
      }
      return;
    }
    case bridge::CommandKind::kHistoryDelete:
    case bridge::CommandKind::kHistoryClear: {
      history::HistoryService* history = HistoryServiceFactory::GetForProfile(
          profile_, ServiceAccessType::EXPLICIT_ACCESS);
      if (!history) {
        return;
      }
      auto done = base::BindOnce(
          [](base::WeakPtr<Library> self) {
            if (self && self->bridge_->connected()) {
              self->bridge_->WriteMessage(
                  base::DictValue().Set("type", "historyChanged"));
            }
          },
          weak_factory_.GetWeakPtr());
      if (command.kind == bridge::CommandKind::kHistoryDelete) {
        // Every visit to each page, as the history page's "Remove" does.
        history->DeleteURLs(command.urls);
        base::SingleThreadTaskRunner::GetCurrentDefault()->PostTask(
            FROM_HERE, std::move(done));
      } else {
        history->ExpireHistoryBetween(
            // Null times leave that end open.
            std::set<GURL>(), std::nullopt, TimeOf(command.from),
            TimeOf(command.to),
            /*user_initiated=*/true, std::move(done), &history_tasks_);
      }
      return;
    }
    default:
      return;
  }
}

}  // namespace dashi
