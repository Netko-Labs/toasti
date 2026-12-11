// Copyright 2026 Netko Labs. MIT License (dashi-browser's LICENSE).

#include "chrome/browser/dashi/dashi_bridge_messages.h"

#include <utility>

#include "base/base64.h"
#include "base/containers/fixed_flat_map.h"
#include "base/json/json_reader.h"
#include "base/json/json_writer.h"
#include "base/strings/utf_string_conversions.h"
#include "base/values.h"
#include "url/url_constants.h"

namespace dashi::bridge {

namespace {

std::string Line(base::DictValue message) {
  std::string out;
  base::JSONWriter::Write(message, &out);
  out.push_back('\n');
  return out;
}

}  // namespace

std::string EncodeHello() {
  return Line(base::DictValue().Set("type", "hello").Set("version", kVersion));
}

std::string EncodeMessage(base::DictValue message) {
  return Line(std::move(message));
}

std::string EncodeFindResult(int32_t tab,
                             int matches,
                             int active,
                             bool final_update) {
  return Line(base::DictValue()
                  .Set("type", "findResult")
                  .Set("tab", tab)
                  .Set("matches", matches)
                  .Set("active", active)
                  .Set("final", final_update));
}

std::string FaviconDataUrl(base::span<const uint8_t> png) {
  if (png.empty()) {
    return std::string();
  }
  return "data:image/png;base64," + base::Base64Encode(png);
}

std::string EncodeTabs(const std::vector<Tab>& tabs) {
  base::ListValue list;
  for (const Tab& tab : tabs) {
    list.Append(base::DictValue()
                    .Set("id", tab.id)
                    .Set("window", tab.window)
                    .Set("title", tab.title)
                    .Set("url", tab.url)
                    .Set("loading", tab.loading)
                    .Set("back", tab.can_go_back)
                    .Set("forward", tab.can_go_forward)
                    .Set("active", tab.active)
                    .Set("favicon", tab.favicon)
                    .Set("progress", tab.progress)
                    .Set("crashed", tab.crashed));
  }
  return Line(
      base::DictValue().Set("type", "tabs").Set("tabs", std::move(list)));
}

std::optional<Command> ParseCommand(std::string_view line) {
  if (line.size() > kMaxLine) {
    return std::nullopt;
  }
  std::optional<base::DictValue> message =
      base::JSONReader::ReadDict(line, base::JSON_PARSE_RFC);
  if (!message) {
    return std::nullopt;
  }
  const std::string* type = message->FindString("type");
  if (!type) {
    return std::nullopt;
  }
  static constexpr auto kKinds =
      base::MakeFixedFlatMap<std::string_view, CommandKind>({
          {"go", CommandKind::kGo},
          {"back", CommandKind::kBack},
          {"forward", CommandKind::kForward},
          {"reload", CommandKind::kReload},
          {"stop", CommandKind::kStop},
          {"close", CommandKind::kClose},
          {"activate", CommandKind::kActivate},
          {"colorScheme", CommandKind::kColorScheme},
          {"quit", CommandKind::kQuit},
          {"find", CommandKind::kFind},
          {"stopFind", CommandKind::kStopFind},
          {"answer", CommandKind::kAnswer},
      });
  auto kind = kKinds.find(*type);
  if (kind == kKinds.end()) {
    return std::nullopt;
  }
  Command command;
  command.kind = kind->second;
  if (std::optional<int> tab = message->FindInt("tab")) {
    command.tab = *tab;
  }
  if (command.kind == CommandKind::kColorScheme) {
    const std::string* scheme = message->FindString("scheme");
    if (!scheme || (*scheme != "dark" && *scheme != "light")) {
      return std::nullopt;
    }
    command.dark = *scheme == "dark";
    return command;
  }
  if (command.kind == CommandKind::kQuit) {
    return command;
  }
  if (command.kind == CommandKind::kFind) {
    const std::string* text = message->FindString("text");
    if (!command.tab || !text || text->empty()) {
      return std::nullopt;
    }
    command.text = base::UTF8ToUTF16(*text);
    command.forward = message->FindBool("forward").value_or(true);
    command.case_sensitive = message->FindBool("caseSensitive").value_or(false);
    return command;
  }
  if (command.kind == CommandKind::kAnswer) {
    std::optional<int> id = message->FindInt("id");
    if (!id) {
      return std::nullopt;
    }
    Answer& answer = command.answer;
    answer.id = *id;
    if (const std::string* choice = message->FindString("choice")) {
      answer.choice = *choice;
    }
    if (const base::ListValue* indices = message->FindList("indices")) {
      answer.indices.emplace();
      for (const base::Value& index : *indices) {
        if (!index.is_int() || index.GetInt() < 0) {
          return std::nullopt;
        }
        answer.indices->push_back(index.GetInt());
      }
    }
    answer.accept = message->FindBool("accept");
    if (const std::string* text = message->FindString("text")) {
      answer.text = base::UTF8ToUTF16(*text);
    }
    if (const std::string* username = message->FindString("username")) {
      answer.username = base::UTF8ToUTF16(*username);
      if (const std::string* password = message->FindString("password")) {
        answer.password = base::UTF8ToUTF16(*password);
      }
    }
    if (const std::string* decision = message->FindString("decision")) {
      if (*decision != "allow" && *decision != "allowOnce" &&
          *decision != "block" && *decision != "dismiss") {
        return std::nullopt;
      }
      answer.decision = *decision;
    }
    return command;
  }
  if (command.kind == CommandKind::kStopFind) {
    if (!command.tab) {
      return std::nullopt;
    }
    command.activate = message->FindBool("activate").value_or(false);
    return command;
  }
  if (command.kind == CommandKind::kGo) {
    const std::string* url = message->FindString("url");
    if (!url) {
      return std::nullopt;
    }
    command.url = GURL(*url);
    // The shell turns typed text into an address; a script isn't one.
    if (!command.url.is_valid() ||
        command.url.SchemeIs(url::kJavaScriptScheme)) {
      return std::nullopt;
    }
  } else if (!command.tab) {
    return std::nullopt;
  }
  return command;
}

}  // namespace dashi::bridge
