// Copyright 2026 Netko Labs. MIT license.
#include "chrome/browser/toasti/library_mac.h"

#include <optional>
#include <string>
#include <utility>

#include "chrome/browser/dashi/dashi_bridge_messages.h"
#include "chrome/browser/toasti/channel_mac.h"

namespace toasti {

Library::Library(Channel* channel, Profile* profile)
    : channel_(channel),
      bookmarks_(this, profile),
      history_(this, profile),
      extensions_(this, profile) {}

Library::~Library() = default;

bool Library::connected() const {
  return true;
}

void Library::WriteMessage(base::DictValue message) {
  // The whole tree after every change: a newer one replaces it.
  if (*message.FindString("type") == "bookmarks") {
    channel_->SendLatest(std::move(message));
  } else {
    channel_->Send(message);
  }
}

bool Library::Handle(const base::DictValue& message) {
  const std::string& type = *message.FindString("type");
  if (type.starts_with("extension")) {
    if (auto command = dashi::bridge::ParseCommand(message)) {
      extensions_.Handle(*command, nullptr);
    }
    return true;
  }
  const bool history = type.starts_with("history");
  if (!history && !type.starts_with("bookmark")) {
    return false;
  }
  auto command = dashi::bridge::ParseCommand(message);
  if (command && history) {
    history_.Handle(*command);
    return true;
  }
  if (command && bookmarks_.Handle(*command)) {
    return true;
  }
  // The shell waits for its answer: this one says nothing was kept.
  if (int request = message.FindInt("request").value_or(0)) {
    channel_->Send(
        base::DictValue()
            .Set("type", history ? "historyImported" : "bookmarkAdded")
            .Set("request", request)
            .Set("id", "")
            .Set("added", 0));
  }
  return true;
}

std::optional<GURL> Library::ClickExtension(const base::DictValue& message,
                                            content::WebContents* page) {
  auto command = dashi::bridge::ParseCommand(message);
  return command ? extensions_.Handle(*command, page) : std::nullopt;
}
}  // namespace toasti
