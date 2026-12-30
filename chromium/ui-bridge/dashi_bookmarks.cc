// Copyright 2026 Netko Labs. MIT License (Toasti's LICENSE).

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
#include "chrome/browser/dashi/dashi_bridge_messages.h"
#include "chrome/browser/dashi/dashi_link.h"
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

// How many bookmarks (not folders) it added.
int AddItems(BookmarkModel* model,
             const BookmarkNode* parent,
             const std::vector<bridge::BookmarkItem>& items) {
  int added = 0;
  for (const bridge::BookmarkItem& item : items) {
    const size_t at = parent->children().size();
    if (!item.url.is_empty()) {
      const std::u16string title =
          item.title.empty() ? base::UTF8ToUTF16(item.url.spec()) : item.title;
      model->AddURL(parent, at, title, item.url, nullptr, Added(item.added));
      ++added;
      continue;
    }
    const BookmarkNode* folder =
        model->AddFolder(parent, at, item.title, nullptr, Added(item.added));
    added += AddItems(model, folder, item.children);
  }
  return added;
}

}  // namespace

Bookmarks::Bookmarks(ShellLink* link, Profile* profile)
    : link_(link),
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
  if (!model_ || !model_->loaded() || !link_->connected()) {
    return;
  }
  // During extensive changes (an import, sync) wait for their end, which
  // reports a change again.
  if (model_->IsDoingExtensiveChanges()) {
    return;
  }
  link_->WriteMessage(
      bridge::BookmarksMessage(ToShell(model_->bookmark_bar_node()),
                               ToShell(model_->other_node()),
                               ToShell(model_->mobile_node())));
}

bool Bookmarks::Handle(const bridge::Command& command) {
  if (!model_ || !model_->loaded()) {
    LOG(WARNING) << "Toasti bridge: bookmarks aren't loaded yet";
    return false;
  }
  const auto reply = [&](const BookmarkNode* node, int added) {
    if (command.request != 0 && node) {
      link_->WriteMessage(base::DictValue()
                              .Set("type", "bookmarkAdded")
                              .Set("request", command.request)
                              .Set("id", base::NumberToString(node->id()))
                              .Set("added", added));
    }
    return node != nullptr;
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
        return false;
      }
      const size_t at = Place(parent, command.index);
      if (command.has_url) {
        const std::u16string title =
            command.title.empty() ? base::UTF8ToUTF16(command.url.spec())
                                  : command.title;
        return reply(model_->AddNewURL(parent, at, title, command.url), 1);
      }
      return reply(model_->AddFolder(parent, at, command.title), 0);
    }
    case bridge::CommandKind::kBookmarkEdit:
      if (!node || model_->is_permanent_node(node)) {
        return false;
      }
      if (command.has_title) {
        model_->SetTitle(node, command.title, kUser);
      }
      if (command.has_url && node->is_url()) {
        model_->SetURL(node, command.url, kUser);
      }
      return true;
    case bridge::CommandKind::kBookmarkMove:
      // Never into itself or a folder inside it (HasAncestor is true for
      // the node itself too; said outright here).
      if (!node || !parent || model_->is_permanent_node(node) ||
          !parent->is_folder() || parent == node ||
          parent->HasAncestor(node)) {
        return false;
      }
      model_->Move(node, parent, Place(parent, command.index));
      return true;
    case bridge::CommandKind::kBookmarkRemove:
      if (!node || model_->is_permanent_node(node)) {
        return false;
      }
      model_->Remove(node, kUser, FROM_HERE);
      return true;
    case bridge::CommandKind::kBookmarkImport: {
      // Other bookmarks, unless a folder is named.
      const BookmarkNode* into =
          command.parent ? parent : model_->other_node();
      if (!into || !into->is_folder()) {
        return false;
      }
      // As Chrome's importer writes: one extensive change, which also
      // keeps the undo service out (it can't group while suspended).
      model_->BeginExtensiveChanges();
      if (!command.title.empty()) {
        into = model_->AddFolder(into, Place(into, command.index),
                                 command.title);
      }
      const int added = AddItems(model_, into, command.items);
      model_->EndExtensiveChanges();
      return reply(into, added);
    }
    default:
      return false;
  }
}

}  // namespace dashi
