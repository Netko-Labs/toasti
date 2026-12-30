// Copyright 2026 Netko Labs. MIT License (Toasti's LICENSE).

#ifndef CHROME_BROWSER_DASHI_DASHI_BOOKMARKS_H_
#define CHROME_BROWSER_DASHI_DASHI_BOOKMARKS_H_

#include "base/memory/raw_ptr.h"
#include "base/memory/weak_ptr.h"
#include "base/scoped_observation.h"
#include "components/bookmarks/browser/base_bookmark_model_observer.h"
#include "components/bookmarks/browser/bookmark_model.h"

class Profile;

namespace dashi {

class ShellLink;

namespace bridge {
struct Command;
}

// The profile's bookmarks for the shell's Library (docs/bridge.md,
// "Bookmarks"): Chrome's bookmark model, the one its own bookmark manager
// edits, sent whole to the shell once loaded and after every change
// (whoever made it: the shell, an extension, an import), coalesced to one
// message per task; and the shell's adds, renames, moves, removals and
// imports done in it. Lives with the bridge, on the UI thread.
class Bookmarks : public bookmarks::BaseBookmarkModelObserver {
 public:
  Bookmarks(ShellLink* link, Profile* profile);
  Bookmarks(const Bookmarks&) = delete;
  Bookmarks& operator=(const Bookmarks&) = delete;
  ~Bookmarks() override;

  // kBookmarkAdd, kBookmarkEdit, kBookmarkMove, kBookmarkRemove and
  // kBookmarkImport. False when it did nothing: not loaded yet, or a node
  // that is gone or may not change.
  bool Handle(const bridge::Command& command);

  // bookmarks::BaseBookmarkModelObserver:
  void BookmarkModelChanged() override;
  void BookmarkModelBeingDeleted() override;
  void ExtensiveBookmarkChangesEnded() override;

 private:
  void Send();

  raw_ptr<ShellLink> link_;
  raw_ptr<bookmarks::BookmarkModel> model_;
  bool scheduled_ = false;
  base::ScopedObservation<bookmarks::BookmarkModel,
                          bookmarks::BookmarkModelObserver>
      observation_{this};
  base::WeakPtrFactory<Bookmarks> weak_factory_{this};
};

}  // namespace dashi

#endif  // CHROME_BROWSER_DASHI_DASHI_BOOKMARKS_H_
