// Copyright 2026 Netko Labs. MIT License (Toasti's LICENSE).
// conventions: >300 lines — every message and its parser, one table; split when next touched

#include "chrome/browser/dashi/dashi_bridge_messages.h"

#include <algorithm>
#include <functional>
#include <span>
#include <string_view>
#include <utility>

#include "base/base64.h"
#include "base/containers/fixed_flat_map.h"
#include "base/containers/fixed_flat_set.h"
#include "base/files/file_path.h"
#include "base/json/json_reader.h"
#include "base/json/json_writer.h"
#include "base/strings/string_number_conversions.h"
#include "base/strings/string_split.h"
#include "base/strings/string_util.h"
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

// A BookmarkNode id as the shell writes it: a string of digits.
std::optional<int64_t> BookmarkId(const base::DictValue& message,
                                  std::string_view key) {
  const std::string* text = message.FindString(key);
  int64_t id = 0;
  if (!text || !base::StringToInt64(*text, &id) || id <= 0) {
    return std::nullopt;
  }
  return id;
}

base::DictValue BookmarkNodeValue(const BookmarkNode& node) {
  base::DictValue value;
  value.Set("id", base::NumberToString(node.id));
  value.Set("title", node.title);
  value.Set("added", node.added);
  if (!node.folder) {
    value.Set("url", node.url);
    return value;
  }
  base::ListValue children;
  for (const BookmarkNode& child : node.children) {
    children.Append(BookmarkNodeValue(child));
  }
  value.Set("children", std::move(children));
  return value;
}

// An imported tree's items: `{title, url}` or `{title, children}`, at most
// `kMaxBookmarkDepth` deep and `kMaxBookmarkImport` in all. False for a
// malformed one; items without a valid URL or children are skipped.
// A language as Chrome's language settings name it: "en", "en-US",
// "zh-Hant", "es-419".
bool IsLanguageCode(std::string_view code) {
  std::vector<std::string_view> parts = base::SplitStringPiece(
      code, "-", base::KEEP_WHITESPACE, base::SPLIT_WANT_ALL);
  if (parts.empty() || parts[0].size() < 2 || parts[0].size() > 3 ||
      !std::ranges::all_of(parts[0], base::IsAsciiAlpha<char>)) {
    return false;
  }
  return parts.size() <= 3 &&
         std::ranges::all_of(
             std::span(parts).subspan(1u), [](std::string_view part) {
               return part.size() >= 2 && part.size() <= 8 &&
                      std::ranges::all_of(part, base::IsAsciiAlphaNumeric<char>);
             });
}

bool ParseBookmarkItems(const base::ListValue& list,
                        int depth,
                        size_t& count,
                        std::vector<BookmarkItem>& out) {
  if (depth > kMaxBookmarkDepth) {
    return false;
  }
  for (const base::Value& value : list) {
    const base::DictValue* dict = value.GetIfDict();
    if (!dict || ++count > kMaxBookmarkImport) {
      return false;
    }
    BookmarkItem item;
    if (const std::string* title = dict->FindString("title")) {
      item.title = base::UTF8ToUTF16(*title);
    }
    item.added = std::max(0.0, dict->FindDouble("added").value_or(0));
    if (const base::ListValue* children = dict->FindList("children")) {
      if (!ParseBookmarkItems(*children, depth + 1, count, item.children)) {
        return false;
      }
    } else {
      const std::string* url = dict->FindString("url");
      item.url = GURL(url ? *url : std::string());
      if (!item.url.is_valid()) {
        continue;
      }
    }
    out.push_back(std::move(item));
  }
  return true;
}

}  // namespace

base::DictValue BookmarksMessage(const BookmarkNode& bar,
                                 const BookmarkNode& other,
                                 const BookmarkNode& mobile) {
  return base::DictValue()
      .Set("type", "bookmarks")
      .Set("bar", BookmarkNodeValue(bar))
      .Set("other", BookmarkNodeValue(other))
      .Set("mobile", BookmarkNodeValue(mobile));
}

std::string EncodeBookmarks(const BookmarkNode& bar,
                            const BookmarkNode& other,
                            const BookmarkNode& mobile) {
  return Line(BookmarksMessage(bar, other, mobile));
}

base::DictValue ReadingListMessage(std::vector<ReadingListItem> items) {
  std::ranges::stable_sort(items, std::ranges::greater(),
                           &ReadingListItem::added);
  base::ListValue entries;
  for (const ReadingListItem& item : items) {
    entries.Append(base::DictValue()
                       .Set("url", item.url)
                       .Set("title", item.title)
                       .Set("read", item.read)
                       .Set("added", item.added)
                       .Set("updated", item.updated));
  }
  return base::DictValue()
      .Set("type", "readingList")
      .Set("entries", std::move(entries));
}

std::string EncodeHello() {
  // The commands beyond version 1's that this Chrome takes.
  return Line(base::DictValue()
                  .Set("type", "hello")
                  .Set("version", kVersion)
                  .Set("features", base::ListValue()
                                              .Append("clearData")
                                              .Append("downloadFolder")
                                              .Append("mute")
                                              .Append("media")
                                              .Append("zoom")
                                              .Append("site")
                                              .Append("sleep")
                                              .Append("duplicate")
                                              .Append("pickers")
                                              .Append("panes")
                                              .Append("bookmarks")
                                              .Append("historyImport")
                                              .Append("extensions")
                                              .Append("extensionInstall")
                                              .Append("sites")
                                              .Append("sitePatterns")
                                              .Append("languages")
                                              .Append("downloadAsk")
                                              .Append("print")
                                              .Append("devtools")
                                              .Append("readingList")
                                              .Append("files")));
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

std::string EncodeTabs(const std::vector<Tab>& tabs,
                       const std::vector<Window>& windows) {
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
                    .Set("crashed", tab.crashed)
                    .Set("target", tab.target)
                    .Set("audible", tab.audible)
                    .Set("muted", tab.muted)
                    .Set("zoom", tab.zoom)
                    .Set("security", tab.security)
                    .Set("sleep", tab.sleep));
  }
  base::ListValue window_list;
  for (const Window& window : windows) {
    window_list.Append(base::DictValue()
                           .Set("id", window.id)
                           .Set("role", window.role)
                           .Set("socket", window.socket)
                           .Set("focused", window.focused));
  }
  return Line(base::DictValue()
                  .Set("type", "tabs")
                  .Set("tabs", std::move(list))
                  .Set("windows", std::move(window_list)));
}

std::string EncodeMedia(const Media& media) {
  base::ListValue actions;
  for (const std::string& action : media.actions) {
    actions.Append(action);
  }
  return Line(base::DictValue()
                  .Set("type", "media")
                  .Set("tab", media.tab)
                  .Set("state", media.state)
                  .Set("title", media.title)
                  .Set("artist", media.artist)
                  .Set("album", media.album)
                  .Set("artwork", media.artwork)
                  .Set("actions", std::move(actions))
                  .Set("video", media.video)
                  .Set("pip", media.pip));
}

std::optional<Command> ParseCommand(std::string_view line) {
  if (line.size() > kMaxLine) {
    return std::nullopt;
  }
  std::optional<base::DictValue> message =
      base::JSONReader::ReadDict(line, base::JSON_PARSE_RFC);
  return message ? ParseCommand(*message) : std::nullopt;
}

std::optional<Command> ParseCommand(const base::DictValue& root) {
  const base::DictValue* message = &root;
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
          {"download", CommandKind::kDownload},
          {"history", CommandKind::kHistory},
          {"historyDelete", CommandKind::kHistoryDelete},
          {"historyClear", CommandKind::kHistoryClear},
          {"clearData", CommandKind::kClearData},
          {"downloadFolder", CommandKind::kDownloadFolder},
          {"exitFullscreen", CommandKind::kExitFullscreen},
          {"mute", CommandKind::kMute},
          {"media", CommandKind::kMedia},
          {"zoom", CommandKind::kZoom},
          {"sleep", CommandKind::kSleep},
          {"duplicate", CommandKind::kDuplicate},
          {"site", CommandKind::kSite},
          {"sitePermission", CommandKind::kSitePermission},
          {"clearSite", CommandKind::kClearSite},
          {"pane", CommandKind::kPane},
          {"unpane", CommandKind::kUnpane},
          {"glance", CommandKind::kGlance},
          {"bookmarkAdd", CommandKind::kBookmarkAdd},
          {"bookmarkEdit", CommandKind::kBookmarkEdit},
          {"bookmarkMove", CommandKind::kBookmarkMove},
          {"bookmarkRemove", CommandKind::kBookmarkRemove},
          {"bookmarkImport", CommandKind::kBookmarkImport},
          {"historyImport", CommandKind::kHistoryImport},
          {"extensionEnable", CommandKind::kExtensionEnable},
          {"extensionRemove", CommandKind::kExtensionRemove},
          {"extensionReload", CommandKind::kExtensionReload},
          {"extensionSiteAccess", CommandKind::kExtensionSiteAccess},
          {"extensionDeveloperMode", CommandKind::kExtensionDeveloperMode},
          {"extensionLoadUnpacked", CommandKind::kExtensionLoadUnpacked},
          {"extensionAction", CommandKind::kExtensionAction},
          {"extensionInstallFile", CommandKind::kExtensionInstallFile},
          {"downloadAsk", CommandKind::kDownloadAsk},
          {"sites", CommandKind::kSites},
          {"forgetSite", CommandKind::kForgetSite},
          {"languages", CommandKind::kLanguages},
          {"spellCheck", CommandKind::kSpellCheck},
          {"printers", CommandKind::kPrinters},
          {"printerOptions", CommandKind::kPrinterOptions},
          {"printPreview", CommandKind::kPrintPreview},
          {"print", CommandKind::kPrint},
          {"devtools", CommandKind::kDevTools},
          {"readingListAdd", CommandKind::kReadingListAdd},
          {"readingListRemove", CommandKind::kReadingListRemove},
          {"readingListRead", CommandKind::kReadingListRead},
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
    if (const std::string* value = message->FindString("value")) {
      answer.value = *value;
    }
    if (const base::ListValue* paths = message->FindList("paths")) {
      answer.paths.emplace();
      for (const base::Value& path : *paths) {
        // Absolute, and never a way up out of where it names.
        if (!path.is_string() || !path.GetString().starts_with('/') ||
            base::FilePath(path.GetString()).ReferencesParent()) {
          return std::nullopt;
        }
        answer.paths->push_back(path.GetString());
      }
    }
    return command;
  }
  if (command.kind == CommandKind::kDownload) {
    static constexpr auto kActions = base::MakeFixedFlatSet<std::string_view>(
        {"open", "show", "cancel", "pause", "resume", "retry", "keep",
         "discard", "remove"});
    const std::string* download = message->FindString("download");
    const std::string* action = message->FindString("action");
    if (!download || download->empty() || !action ||
        !kActions.contains(*action)) {
      return std::nullopt;
    }
    command.download = *download;
    command.action = *action;
    return command;
  }
  if (command.kind == CommandKind::kHistory) {
    std::optional<int> request = message->FindInt("request");
    if (!request) {
      return std::nullopt;
    }
    command.request = *request;
    if (const std::string* text = message->FindString("text")) {
      command.text = base::UTF8ToUTF16(*text);
    }
    command.max = std::clamp(message->FindInt("max").value_or(100), 1, 500);
    command.before = std::max(0.0, message->FindDouble("before").value_or(0));
    return command;
  }
  if (command.kind == CommandKind::kHistoryDelete) {
    const base::ListValue* urls = message->FindList("urls");
    if (!urls) {
      return std::nullopt;
    }
    for (const base::Value& url : *urls) {
      GURL gurl(url.is_string() ? url.GetString() : std::string());
      if (gurl.is_valid()) {
        command.urls.push_back(std::move(gurl));
      }
    }
    if (command.urls.empty()) {
      return std::nullopt;
    }
    return command;
  }
  if (command.kind == CommandKind::kHistoryClear) {
    command.from = std::max(0.0, message->FindDouble("from").value_or(0));
    command.to = std::max(0.0, message->FindDouble("to").value_or(0));
    if (command.to != 0 && command.to < command.from) {
      return std::nullopt;
    }
    return command;
  }
  if (command.kind == CommandKind::kClearData) {
    static constexpr auto kWhat = base::MakeFixedFlatSet<std::string_view>(
        {"history", "cookies", "cache"});
    static constexpr auto kSince = base::MakeFixedFlatSet<std::string_view>(
        {"hour", "day", "week", "all"});
    const base::ListValue* what = message->FindList("what");
    const std::string* since = message->FindString("since");
    if (!what || what->empty() || !since || !kSince.contains(*since)) {
      return std::nullopt;
    }
    for (const base::Value& item : *what) {
      if (!item.is_string() || !kWhat.contains(item.GetString())) {
        return std::nullopt;
      }
      command.clear.push_back(item.GetString());
    }
    command.since = *since;
    return command;
  }
  if (command.kind == CommandKind::kDownloadFolder) {
    // A folder the shell chose: absolute, and nothing relative in it.
    const std::string* path = message->FindString("path");
    if (!path) {
      return std::nullopt;
    }
    command.folder = base::FilePath(*path);
    if (!command.folder.IsAbsolute() || command.folder.ReferencesParent()) {
      return std::nullopt;
    }
    return command;
  }
  if (command.kind == CommandKind::kDownloadAsk) {
    std::optional<bool> on = message->FindBool("on");
    if (!on) {
      return std::nullopt;
    }
    command.enabled = *on;
    return command;
  }
  if (command.kind == CommandKind::kSites) {
    return command;
  }
  if (command.kind == CommandKind::kForgetSite) {
    // A host, as `sites` names it: what a URL would make of it, unchanged.
    const std::string* site = message->FindString("site");
    if (!site || site->empty() ||
        GURL("https://" + *site + "/").host() != *site) {
      return std::nullopt;
    }
    command.site = *site;
    return command;
  }
  if (command.kind == CommandKind::kLanguages ||
      command.kind == CommandKind::kSpellCheck) {
    if (command.kind == CommandKind::kSpellCheck) {
      std::optional<bool> on = message->FindBool("on");
      if (!on) {
        return std::nullopt;
      }
      command.enabled = *on;
    }
    const base::ListValue* languages = message->FindList("languages");
    if (!languages) {
      if (command.kind == CommandKind::kLanguages) {
        return std::nullopt;
      }
      return command;
    }
    if (languages->size() > kMaxLanguages ||
        (command.kind == CommandKind::kLanguages && languages->empty())) {
      return std::nullopt;
    }
    command.has_languages = true;
    for (const base::Value& value : *languages) {
      const std::string* code = value.GetIfString();
      if (!code || !IsLanguageCode(*code) ||
          std::ranges::contains(command.languages, *code)) {
        return std::nullopt;
      }
      command.languages.push_back(*code);
    }
    return command;
  }
  if (command.kind == CommandKind::kPrinters) {
    return command;
  }
  if (command.kind == CommandKind::kPrinterOptions ||
      command.kind == CommandKind::kPrintPreview ||
      command.kind == CommandKind::kPrint) {
    PrintOptions& print = command.print;
    if (command.kind != CommandKind::kPrintPreview) {
      const std::string* printer = message->FindString("printer");
      if (!printer || printer->empty() || printer->size() > 512) {
        return std::nullopt;
      }
      print.printer = *printer;
    }
    if (command.kind == CommandKind::kPrinterOptions) {
      return command;
    }
    if (!command.tab) {
      return std::nullopt;
    }
    command.request = message->FindInt("request").value_or(0);
    // A whole number in [low, high], or `fallback` when it isn't given.
    auto number = [&](std::string_view key, int low, int high,
                      int fallback) -> std::optional<int> {
      const base::Value* value = message->Find(key);
      if (!value) {
        return fallback;
      }
      if (!value->is_int() || value->GetInt() < low ||
          value->GetInt() > high) {
        return std::nullopt;
      }
      return value->GetInt();
    };
    print.landscape = message->FindBool("landscape").value_or(false);
    print.color = message->FindBool("color").value_or(true);
    if (command.kind == CommandKind::kPrint) {
      if (print.printer == "pdf") {
        const std::string* path = message->FindString("path");
        if (!path) {
          return std::nullopt;
        }
        print.path = base::FilePath(*path);
        if (!print.path.IsAbsolute() || print.path.ReferencesParent() ||
            !print.path.MatchesExtension(FILE_PATH_LITERAL(".pdf"))) {
          return std::nullopt;
        }
      }
      static constexpr auto kDuplex = base::MakeFixedFlatSet<std::string_view>(
          {"simplex", "long", "short"});
      const std::string* duplex = message->FindString("duplex");
      const std::string* paper = message->FindString("paper");
      std::optional<int> copies = number("copies", 1, 999, 1);
      std::optional<int> dpi = number("dpi", 0, 10000, 0);
      if ((duplex && !kDuplex.contains(*duplex)) || !copies || !dpi ||
          (paper && paper->size() > 256)) {
        return std::nullopt;
      }
      print.duplex = duplex ? *duplex : "simplex";
      print.paper_vendor = paper ? *paper : std::string();
      print.copies = *copies;
      print.dpi = *dpi;
      print.collate = message->FindBool("collate").value_or(true);
      return command;
    }
    // kPrintPreview: the paper (1 cm to 5 m a side) and the layout.
    const base::DictValue* paper = message->FindDict("paper");
    if (!paper) {
      return std::nullopt;
    }
    std::optional<int> width = paper->FindInt("width");
    std::optional<int> height = paper->FindInt("height");
    if (!width || !height || *width < 10000 || *height < 10000 ||
        *width > 5000000 || *height > 5000000) {
      return std::nullopt;
    }
    print.paper_width = *width;
    print.paper_height = *height;
    const base::Value* margins = message->Find("margins");
    if (margins && margins->is_string() &&
        (margins->GetString() == "default" ||
         margins->GetString() == "none")) {
      print.margins = margins->GetString();
    } else if (margins && margins->is_dict()) {
      // Each side at most a third of the paper.
      const base::DictValue& sides = margins->GetDict();
      std::optional<int> top = sides.FindInt("top");
      std::optional<int> right = sides.FindInt("right");
      std::optional<int> bottom = sides.FindInt("bottom");
      std::optional<int> left = sides.FindInt("left");
      const int across = std::min(*width, *height) / 3;
      if (!top || !right || !bottom || !left || *top < 0 || *right < 0 ||
          *bottom < 0 || *left < 0 || *top > across || *right > across ||
          *bottom > across || *left > across) {
        return std::nullopt;
      }
      print.margins = "custom";
      print.margin_top = *top;
      print.margin_right = *right;
      print.margin_bottom = *bottom;
      print.margin_left = *left;
    } else if (margins) {
      return std::nullopt;
    }
    std::optional<int> scale = number("scale", 10, 200, 100);
    std::optional<int> preview_width = number("width", 50, 1200, 300);
    const std::string* pages = message->FindString("pages");
    if (!scale || !preview_width ||
        (pages && (pages->size() > 256 ||
                   !std::ranges::all_of(*pages, [](char c) {
                     return base::IsAsciiDigit(c) || c == ',' || c == '-' ||
                            c == ' ';
                   })))) {
      return std::nullopt;
    }
    print.scale = *scale;
    print.preview_width = *preview_width;
    print.pages = pages ? *pages : std::string();
    print.backgrounds = message->FindBool("backgrounds").value_or(false);
    print.header_footer = message->FindBool("headerFooter").value_or(false);
    return command;
  }
  if (command.kind == CommandKind::kMute) {
    std::optional<bool> muted = message->FindBool("muted");
    if (!command.tab || !muted) {
      return std::nullopt;
    }
    command.muted = *muted;
    return command;
  }
  if (command.kind == CommandKind::kMedia) {
    static constexpr auto kActions = base::MakeFixedFlatSet<std::string_view>(
        {"play", "pause", "previousTrack", "nextTrack"});
    const std::string* action = message->FindString("action");
    if (!command.tab || !action || !kActions.contains(*action)) {
      return std::nullopt;
    }
    command.media_action = *action;
    return command;
  }
  if (command.kind == CommandKind::kZoom) {
    static constexpr auto kHow = base::MakeFixedFlatSet<std::string_view>(
        {"in", "out", "reset", "set"});
    const std::string* how = message->FindString("how");
    if (!command.tab || !how || !kHow.contains(*how)) {
      return std::nullopt;
    }
    command.zoom = *how;
    if (*how == "set") {
      std::optional<int> percent = message->FindInt("percent");
      if (!percent) {
        return std::nullopt;
      }
      command.percent = std::clamp(*percent, 25, 500);
    }
    return command;
  }
  if (command.kind == CommandKind::kSitePermission) {
    static constexpr auto kSettings = base::MakeFixedFlatSet<std::string_view>(
        {"ask", "allow", "block", "default"});
    const std::string* kind = message->FindString("kind");
    const std::string* setting = message->FindString("setting");
    // The shown tab's site, or (Settings › Sites) a site's rule by its
    // pattern: one of them, never both.
    const std::string* pattern = message->FindString("pattern");
    const bool by_pattern = pattern && !pattern->empty() && pattern->size() <= 512;
    if (!kind || kind->empty() || !setting || !kSettings.contains(*setting) ||
        (pattern && !by_pattern) || by_pattern == command.tab.has_value()) {
      return std::nullopt;
    }
    command.permission = *kind;
    command.setting = *setting;
    if (by_pattern) {
      command.pattern = *pattern;
    }
    return command;
  }
  if (command.kind == CommandKind::kBookmarkAdd ||
      command.kind == CommandKind::kBookmarkEdit ||
      command.kind == CommandKind::kBookmarkMove ||
      command.kind == CommandKind::kBookmarkRemove ||
      command.kind == CommandKind::kBookmarkImport) {
    const bool adds = command.kind == CommandKind::kBookmarkAdd ||
                      command.kind == CommandKind::kBookmarkImport;
    if (adds || command.kind == CommandKind::kBookmarkMove) {
      // An import goes to other bookmarks unless it names a folder.
      std::optional<int64_t> parent = BookmarkId(*message, "parent");
      if (!parent && command.kind != CommandKind::kBookmarkImport) {
        return std::nullopt;
      }
      command.parent = parent.value_or(0);
      if (std::optional<int> index = message->FindInt("index")) {
        if (*index < 0) {
          return std::nullopt;
        }
        command.index = static_cast<size_t>(*index);
      }
    }
    if (!adds) {
      std::optional<int64_t> bookmark = BookmarkId(*message, "id");
      if (!bookmark) {
        return std::nullopt;
      }
      command.bookmark = *bookmark;
    }
    if (const std::string* title = message->FindString("title")) {
      command.title = base::UTF8ToUTF16(*title);
      command.has_title = true;
    }
    if (const std::string* url = message->FindString("url")) {
      command.url = GURL(*url);
      command.has_url = true;
      if (!command.url.is_valid()) {
        return std::nullopt;
      }
    }
    command.request = message->FindInt("request").value_or(0);
    if (command.kind == CommandKind::kBookmarkAdd && !command.has_url &&
        !command.has_title) {
      return std::nullopt;  // a folder needs a name
    }
    if (command.kind == CommandKind::kBookmarkEdit && !command.has_url &&
        !command.has_title) {
      return std::nullopt;
    }
    if (command.kind == CommandKind::kBookmarkImport) {
      const base::ListValue* items = message->FindList("items");
      size_t count = 0;
      if (!items || !ParseBookmarkItems(*items, 0, count, command.items)) {
        return std::nullopt;
      }
    }
    return command;
  }
  if (command.kind == CommandKind::kExtensionDeveloperMode) {
    std::optional<bool> on = message->FindBool("on");
    if (!on) {
      return std::nullopt;
    }
    command.enabled = *on;
    return command;
  }
  if (command.kind == CommandKind::kExtensionLoadUnpacked ||
      command.kind == CommandKind::kExtensionInstallFile) {
    const std::string* path = message->FindString("path");
    if (!path) {
      return std::nullopt;
    }
    command.folder = base::FilePath(*path);
    if (!command.folder.IsAbsolute() || command.folder.ReferencesParent()) {
      return std::nullopt;
    }
    if (command.kind == CommandKind::kExtensionInstallFile &&
        !command.folder.MatchesExtension(FILE_PATH_LITERAL(".crx"))) {
      return std::nullopt;
    }
    return command;
  }
  if (command.kind == CommandKind::kExtensionEnable ||
      command.kind == CommandKind::kExtensionRemove ||
      command.kind == CommandKind::kExtensionReload ||
      command.kind == CommandKind::kExtensionSiteAccess ||
      command.kind == CommandKind::kExtensionAction) {
    const std::string* id = message->FindString("id");
    // An extension's id: 32 letters from a to p.
    if (!id || id->size() != 32 ||
        !std::ranges::all_of(*id, [](char c) { return c >= 'a' && c <= 'p'; })) {
      return std::nullopt;
    }
    command.extension = *id;
    if (command.kind == CommandKind::kExtensionEnable) {
      std::optional<bool> enabled = message->FindBool("enabled");
      if (!enabled) {
        return std::nullopt;
      }
      command.enabled = *enabled;
    }
    if (command.kind == CommandKind::kExtensionAction && !command.tab) {
      return std::nullopt;
    }
    if (command.kind == CommandKind::kExtensionSiteAccess) {
      static constexpr auto kAccess = base::MakeFixedFlatSet<std::string_view>(
          {"onClick", "onSpecificSites", "onAllSites"});
      const std::string* access = message->FindString("access");
      const std::string* site = message->FindString("site");
      if (access && kAccess.contains(*access)) {
        command.access = *access;
      } else if (site) {
        command.url = GURL(*site);
        command.enabled = message->FindBool("granted").value_or(true);
        if (!command.url.is_valid() || !command.url.SchemeIsHTTPOrHTTPS()) {
          return std::nullopt;
        }
      } else {
        return std::nullopt;
      }
    }
    return command;
  }
  if (command.kind == CommandKind::kHistoryImport) {
    const base::ListValue* entries = message->FindList("entries");
    const std::string* from = message->FindString("from");
    if (!entries || !from || entries->size() > kMaxHistoryImport) {
      return std::nullopt;
    }
    command.source = *from;
    command.request = message->FindInt("request").value_or(0);
    for (const base::Value& value : *entries) {
      const base::DictValue* entry = value.GetIfDict();
      if (!entry) {
        return std::nullopt;
      }
      const std::string* url = entry->FindString("url");
      HistoryItem item;
      item.url = GURL(url ? *url : std::string());
      // Only pages: a script or a browser's own page isn't history to keep.
      if (!item.url.is_valid() || !item.url.SchemeIsHTTPOrHTTPS()) {
        continue;
      }
      if (const std::string* title = entry->FindString("title")) {
        item.title = base::UTF8ToUTF16(*title);
      }
      item.visits = std::max(1, entry->FindInt("visits").value_or(1));
      item.typed = std::max(0, entry->FindInt("typed").value_or(0));
      item.last = std::max(0.0, entry->FindDouble("last").value_or(0));
      if (item.last == 0) {
        continue;  // a visit needs a time
      }
      command.history.push_back(std::move(item));
    }
    return command;
  }
  if (command.kind == CommandKind::kStopFind ||
      command.kind == CommandKind::kUnpane) {
    if (!command.tab) {
      return std::nullopt;
    }
    command.activate = message->FindBool("activate").value_or(false);
    return command;
  }
  if (command.kind == CommandKind::kReadingListAdd ||
      command.kind == CommandKind::kReadingListRemove ||
      command.kind == CommandKind::kReadingListRead) {
    // Pages only: Chrome's reading list keeps http and https.
    const std::string* url = message->FindString("url");
    if (!url) {
      return std::nullopt;
    }
    command.url = GURL(*url);
    if (!command.url.is_valid() || !command.url.SchemeIsHTTPOrHTTPS()) {
      return std::nullopt;
    }
    if (const std::string* title = message->FindString("title")) {
      command.title = base::UTF8ToUTF16(*title);
    }
    command.enabled = message->FindBool("read").value_or(true);
    return command;
  }
  if (command.kind == CommandKind::kGo ||
      command.kind == CommandKind::kGlance) {
    const std::string* url = message->FindString("url");
    if (!url) {
      return std::nullopt;
    }
    command.url = GURL(*url);
    command.background = message->FindBool("background").value_or(false);
    command.asleep =
        command.background && message->FindBool("asleep").value_or(false);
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
