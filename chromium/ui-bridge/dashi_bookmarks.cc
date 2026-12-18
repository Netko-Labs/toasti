// Copyright 2026 Netko Labs. MIT License (dashi-browser's LICENSE).

#include "chrome/browser/dashi/dashi_bookmarks.h"

#include <algorithm>
#include <optional>
#include <string>
#include <utility>

#include "base/functional/bind.h"
#include "base/location.h"
#include "base/logging.h"
#include "base/strings/string_number_conversions.h"
#include "base/strings/utf_string_conversions.h"
#include "base/task/single_thread_task_runner.h"
#include "base/time/time.h"
#include "base/values.h"
#include "chrome/browser/bookmarks/bookmark_model_factory.h"
#include "chrome/browser/dashi/dashi_bridge.h"
#include "chrome/browser/dashi/dashi_bridge_messages.h"
#include "chrome/browser/profiles/profile.h"
#include "components/bookmarks/browser/bookmark_node.h"
#include "components/bookmarks/browser/bookmark_utils.h"
#include "components/bookmarks/common/bookmark_metrics.h"

namespace dashi {

namespace {

using bookmarks::BookmarkModel;
using bookmarks::BookmarkNode;

bridge::BookmarkNode ToShell(const BookmarkNode* node) {
  bridge::BookmarkNode out;
  out.id = node->id();
  out.title = base::UTF16ToUTF8(node->GetTitle());
  out.added = node->date_added().InMillisecondsFSinceUnixEpoch();
  out.folder = node->is_folder();
  if (!out.folder) {
    out.url = node->url().spec();
    return out;
  }
  out.children.reserve(node->children().size());
  for (const auto& child : node->children()) {
    out.children.push_back(ToShell(child.get()));
  }
  return out;
}

// Where in `parent` a node goes: `index`, or the end, never past it.
size_t Place(const BookmarkNode* parent, std::optional<size_t> index) {
  return std::min(index.value_or(parent->children().size()),
                  parent->children().size());
}

std::optional<base::Time> Added(double ms) {
  if (ms <= 0) {
    return std::nullopt;
  }
  return base::Time::FromMillisecondsSinceUnixEpoch(ms);
}

void AddItems(BookmarkModel* model,
              const BookmarkNode* parent,
              const std::vector<bridge::BookmarkItem>& items) {
  for (const bridge::BookmarkItem& item : items) {
    const size_t at = parent->children().size();
    if (!item.url.is_empty()) {
      const std::u16string title =
          item.title.empty() ? base::UTF8ToUTF16(item.url.spec()) : item.title;
      model->AddURL(parent, at, title, item.url, nullptr, Added(item.added));
      continue;
    }
    const BookmarkNode* folder =
        model->AddFolder(parent, at, item.title, nullptr, Added(item.added));
    AddItems(model, folder, item.children);
  }
}

}  // namespace

Bookmarks::Bookmarks(DashiBridge* bridge, Profile* profile)
    : bridge_(bridge),
      model_(BookmarkModelFactory::GetForBrowserContext(profile)) {
  if (!model_) {
    return;
  }
  observation_.Observe(model_.get());
  // Once loaded (now, or BookmarkModelLoaded): the shell's first `bookmarks`.
  if (model_->loaded()) {
    BookmarkModelChanged();
  }
}

Bookmarks::~Bookmarks() = default;

void Bookmarks::BookmarkModelChanged() {
  // An import's thousands of adds are one message, sent once they are done.
  if (scheduled_ || !model_ || !model_->loaded()) {
    return;
  }
  scheduled_ = true;
  base::SingleThreadTaskRunner::GetCurrentDefault()->PostTask(
      FROM_HERE,
      base::BindOnce(&Bookmarks::Send, weak_factory_.GetWeakPtr()));
}

void Bookmarks::ExtensiveBookmarkChangesEnded() {
  BookmarkModelChanged();
}

void Bookmarks::BookmarkModelBeingDeleted() {
  observation_.Reset();
  model_ = nullptr;
}

void Bookmarks::Send() {
  scheduled_ = false;
  if (!model_ || !model_->loaded() || !bridge_->connected()) {
    return;
  }
  // During extensive changes (an import, sync) wait for their end, which
  // reports a change again.
  if (model_->IsDoingExtensiveChanges()) {
    return;
  }
  bridge_->WriteMessage(
      bridge::BookmarksMessage(ToShell(model_->bookmark_bar_node()),
                               ToShell(model_->other_node()),
                               ToShell(model_->mobile_node())));
}

void Bookmarks::Handle(const bridge::Command& command) {
  if (!model_ || !model_->loaded()) {
    LOG(WARNING) << "Toasti bridge: bookmarks aren't loaded yet";
    return;
  }
  const auto reply = [&](const BookmarkNode* node) {
    if (command.request != 0 && node) {
      bridge_->WriteMessage(base::DictValue()
                                .Set("type", "bookmarkAdded")
                                .Set("request", command.request)
                                .Set("id", base::NumberToString(node->id())));
    }
  };
  const BookmarkNode* parent =
      command.parent ? bookmarks::GetBookmarkNodeByID(model_, command.parent)
                     : nullptr;
  const BookmarkNode* node =
      command.bookmark
          ? bookmarks::GetBookmarkNodeByID(model_, command.bookmark)
          : nullptr;
  constexpr auto kUser = bookmarks::metrics::BookmarkEditSource::kUser;
  switch (command.kind) {
    case bridge::CommandKind::kBookmarkAdd: {
      if (!parent || !parent->is_folder()) {
        return;
      }
      const size_t at = Place(parent, command.index);
      if (command.has_url) {
        const std::u16string title =
            command.title.empty() ? base::UTF8ToUTF16(command.url.spec())
                                  : command.title;
        reply(model_->AddNewURL(parent, at, title, command.url));
      } else {
        reply(model_->AddFolder(parent, at, command.title));
      }
      return;
    }
    case bridge::CommandKind::kBookmarkEdit:
      if (!node || model_->is_permanent_node(node)) {
        return;
      }
      if (command.has_title) {
        model_->SetTitle(node, command.title, kUser);
      }
      if (command.has_url && node->is_url()) {
        model_->SetURL(node, command.url, kUser);
      }
      return;
    case bridge::CommandKind::kBookmarkMove:
      // Never into itself or a folder inside it (HasAncestor is true for
      // the node itself too; said outright here).
      if (!node || !parent || model_->is_permanent_node(node) ||
          !parent->is_folder() || parent == node ||
          parent->HasAncestor(node)) {
        return;
      }
      model_->Move(node, parent, Place(parent, command.index));
      return;
    case bridge::CommandKind::kBookmarkRemove:
      if (!node || model_->is_permanent_node(node)) {
        return;
      }
      model_->Remove(node, kUser, FROM_HERE);
      return;
    case bridge::CommandKind::kBookmarkImport: {
      // Other bookmarks, unless a folder is named.
      const BookmarkNode* into =
          command.parent ? parent : model_->other_node();
      if (!into || !into->is_folder()) {
        return;
      }
      // As Chrome's importer writes: one extensive change, which also
      // keeps the undo service out (it can't group while suspended).
      model_->BeginExtensiveChanges();
      if (!command.title.empty()) {
        into = model_->AddFolder(into, Place(into, command.index),
                                 command.title);
      }
      AddItems(model_, into, command.items);
      model_->EndExtensiveChanges();
      reply(into);
      return;
    }
    default:
      return;
  }
}

}  // namespace dashi
