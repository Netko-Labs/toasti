// Copyright 2026 Netko Labs. MIT License (Toasti's LICENSE).
// conventions: >300 lines — a test for each message; split when next touched

#include "chrome/browser/dashi/dashi_bridge_messages.h"

#include <algorithm>
#include <cstdint>
#include <string>
#include <vector>

#include "base/json/json_reader.h"
#include "base/strings/stringprintf.h"
#include "base/values.h"
#include "testing/gtest/include/gtest/gtest.h"

namespace dashi::bridge {
namespace {

base::DictValue Decode(const std::string& line) {
  EXPECT_FALSE(line.empty());
  EXPECT_EQ(line.back(), '\n');
  std::optional<base::DictValue> dict = base::JSONReader::ReadDict(
      std::string_view(line).substr(0, line.size() - 1), base::JSON_PARSE_RFC);
  EXPECT_TRUE(dict);
  return dict ? std::move(*dict) : base::DictValue();
}

TEST(DashiBridgeMessages, Hello) {
  base::DictValue hello = Decode(EncodeHello());
  EXPECT_EQ(*hello.FindString("type"), "hello");
  EXPECT_EQ(*hello.FindInt("version"), kVersion);
  const base::ListValue* features = hello.FindList("features");
  ASSERT_TRUE(features);
  EXPECT_TRUE(std::ranges::contains(*features, base::Value("clearData")));
  EXPECT_TRUE(std::ranges::contains(*features, base::Value("downloadFolder")));
  EXPECT_TRUE(std::ranges::contains(*features, base::Value("mute")));
  EXPECT_TRUE(std::ranges::contains(*features, base::Value("media")));
  for (const char* feature :
       {"zoom", "site", "sleep", "duplicate", "pickers", "panes", "extensions",
        "extensionInstall", "sites", "languages", "downloadAsk", "print",
        "devtools", "readingList", "files", "sitePatterns"}) {
    EXPECT_TRUE(std::ranges::contains(*features, base::Value(feature)))
        << feature;
  }
}

TEST(DashiBridgeMessages, TabsCarryEveryField) {
  Tab tab;
  tab.id = 7;
  tab.window = 2;
  tab.title = "Example";
  tab.url = "https://example.com/";
  tab.loading = true;
  tab.can_go_back = true;
  tab.active = true;
  tab.favicon = "data:image/png;base64,AAAA";
  tab.progress = 0.5;
  tab.crashed = "oom";
  tab.target = "9A3F0C2E7B1D4E6F8A0B2C4D6E8F0A1B";
  tab.audible = true;
  tab.zoom = 110;
  tab.security = "secure";
  tab.sleep = "discarded";
  base::DictValue tabs = Decode(EncodeTabs({tab}));
  EXPECT_EQ(*tabs.FindString("type"), "tabs");
  const base::ListValue* list = tabs.FindList("tabs");
  ASSERT_TRUE(list);
  ASSERT_EQ(list->size(), 1u);
  const base::DictValue& first = (*list)[0].GetDict();
  EXPECT_EQ(*first.FindInt("id"), 7);
  EXPECT_EQ(*first.FindInt("window"), 2);
  EXPECT_EQ(*first.FindString("title"), "Example");
  EXPECT_EQ(*first.FindString("url"), "https://example.com/");
  EXPECT_EQ(*first.FindBool("loading"), true);
  EXPECT_EQ(*first.FindBool("back"), true);
  EXPECT_EQ(*first.FindBool("forward"), false);
  EXPECT_EQ(*first.FindBool("active"), true);
  EXPECT_EQ(*first.FindString("favicon"), "data:image/png;base64,AAAA");
  EXPECT_DOUBLE_EQ(*first.FindDouble("progress"), 0.5);
  EXPECT_EQ(*first.FindString("crashed"), "oom");
  EXPECT_EQ(*first.FindString("target"), "9A3F0C2E7B1D4E6F8A0B2C4D6E8F0A1B");
  EXPECT_EQ(*first.FindBool("audible"), true);
  EXPECT_EQ(*first.FindBool("muted"), false);
  EXPECT_EQ(*first.FindInt("zoom"), 110);
  EXPECT_EQ(*first.FindString("security"), "secure");
  EXPECT_EQ(*first.FindString("sleep"), "discarded");
}

TEST(DashiBridgeMessages, ATabStartsAwakeAtFullSize) {
  base::DictValue tabs = Decode(EncodeTabs({Tab()}));
  const base::DictValue& first = (*tabs.FindList("tabs"))[0].GetDict();
  EXPECT_EQ(*first.FindInt("zoom"), 100);
  EXPECT_EQ(*first.FindString("security"), "local");
  EXPECT_EQ(*first.FindString("sleep"), "");
}

TEST(DashiBridgeMessages, ZoomSleepAndDuplicate) {
  std::optional<Command> in = ParseCommand(R"({"type":"zoom","tab":3,"how":"in"})");
  ASSERT_TRUE(in);
  EXPECT_EQ(in->kind, CommandKind::kZoom);
  EXPECT_EQ(in->zoom, "in");
  std::optional<Command> set =
      ParseCommand(R"({"type":"zoom","tab":3,"how":"set","percent":900})");
  ASSERT_TRUE(set);
  EXPECT_EQ(set->percent, 500);  // clamped to Chrome's range
  EXPECT_FALSE(ParseCommand(R"({"type":"zoom","tab":3,"how":"set"})"));
  EXPECT_FALSE(ParseCommand(R"({"type":"zoom","tab":3,"how":"sideways"})"));
  EXPECT_FALSE(ParseCommand(R"({"type":"zoom","how":"in"})"));
  std::optional<Command> sleep = ParseCommand(R"({"type":"sleep","tab":4})");
  ASSERT_TRUE(sleep);
  EXPECT_EQ(sleep->kind, CommandKind::kSleep);
  EXPECT_FALSE(ParseCommand(R"({"type":"sleep"})"));
  std::optional<Command> duplicate =
      ParseCommand(R"({"type":"duplicate","tab":4})");
  ASSERT_TRUE(duplicate);
  EXPECT_EQ(duplicate->kind, CommandKind::kDuplicate);
}

TEST(DashiBridgeMessages, DevToolsForATab) {
  std::optional<Command> devtools =
      ParseCommand(R"({"type":"devtools","tab":7})");
  ASSERT_TRUE(devtools);
  EXPECT_EQ(devtools->kind, CommandKind::kDevTools);
  EXPECT_EQ(devtools->tab, 7);
  EXPECT_FALSE(ParseCommand(R"({"type":"devtools"})"));
}

TEST(DashiBridgeMessages, WindowsAndPanes) {
  Window pane;
  pane.id = 9;
  pane.role = "pane";
  pane.socket = "/run/toasti/page.sock-4";
  pane.focused = true;
  base::DictValue tabs = Decode(EncodeTabs({Tab()}, {Window(), pane}));
  const base::ListValue* windows = tabs.FindList("windows");
  ASSERT_TRUE(windows);
  ASSERT_EQ(windows->size(), 2u);
  EXPECT_EQ(*(*windows)[0].GetDict().FindString("role"), "main");
  const base::DictValue& second = (*windows)[1].GetDict();
  EXPECT_EQ(*second.FindInt("id"), 9);
  EXPECT_EQ(*second.FindString("role"), "pane");
  EXPECT_EQ(*second.FindString("socket"), "/run/toasti/page.sock-4");
  EXPECT_TRUE(*second.FindBool("focused"));

  std::optional<Command> to_pane = ParseCommand(R"({"type":"pane","tab":4})");
  ASSERT_TRUE(to_pane);
  EXPECT_EQ(to_pane->kind, CommandKind::kPane);
  EXPECT_FALSE(ParseCommand(R"({"type":"pane"})"));
  std::optional<Command> back =
      ParseCommand(R"({"type":"unpane","tab":4,"activate":true})");
  ASSERT_TRUE(back);
  EXPECT_EQ(back->kind, CommandKind::kUnpane);
  EXPECT_TRUE(back->activate);
  EXPECT_FALSE(ParseCommand(R"({"type":"unpane"})"));
  std::optional<Command> glance =
      ParseCommand(R"({"type":"glance","url":"https://example.com/","tab":4})");
  ASSERT_TRUE(glance);
  EXPECT_EQ(glance->kind, CommandKind::kGlance);
  EXPECT_EQ(glance->url, GURL("https://example.com/"));
  EXPECT_EQ(glance->tab, 4);
  EXPECT_FALSE(ParseCommand(R"({"type":"glance","url":"javascript:void 0"})"));
  EXPECT_FALSE(ParseCommand(R"({"type":"glance"})"));
}

TEST(DashiBridgeMessages, SiteControls) {
  std::optional<Command> site = ParseCommand(R"({"type":"site","tab":2})");
  ASSERT_TRUE(site);
  EXPECT_EQ(site->kind, CommandKind::kSite);
  std::optional<Command> permission = ParseCommand(
      R"({"type":"sitePermission","tab":2,"kind":"camera","setting":"block"})");
  ASSERT_TRUE(permission);
  EXPECT_EQ(permission->kind, CommandKind::kSitePermission);
  EXPECT_EQ(permission->permission, "camera");
  EXPECT_EQ(permission->setting, "block");
  EXPECT_TRUE(ParseCommand(
      R"({"type":"sitePermission","tab":2,"kind":"sound","setting":"default"})"));
  EXPECT_FALSE(ParseCommand(
      R"({"type":"sitePermission","tab":2,"kind":"camera","setting":"maybe"})"));
  EXPECT_FALSE(ParseCommand(
      R"({"type":"sitePermission","tab":2,"setting":"allow"})"));
  // Settings › Sites: a site's rule by its pattern, without a tab.
  std::optional<Command> by_site = ParseCommand(
      R"({"type":"sitePermission","pattern":"https://bread.example:443","kind":"notifications","setting":"allow"})");
  ASSERT_TRUE(by_site);
  EXPECT_EQ(by_site->kind, CommandKind::kSitePermission);
  EXPECT_FALSE(by_site->tab);
  EXPECT_EQ(by_site->pattern, "https://bread.example:443");
  EXPECT_EQ(by_site->setting, "allow");
  EXPECT_TRUE(ParseCommand(
      R"({"type":"sitePermission","pattern":"[*.]bread.example","kind":"javascript","setting":"default"})"));
  // Neither, both, or an empty pattern.
  EXPECT_FALSE(ParseCommand(
      R"({"type":"sitePermission","kind":"camera","setting":"block"})"));
  EXPECT_FALSE(ParseCommand(
      R"({"type":"sitePermission","tab":2,"pattern":"https://a.example:443","kind":"camera","setting":"block"})"));
  EXPECT_FALSE(ParseCommand(
      R"({"type":"sitePermission","pattern":"","kind":"camera","setting":"block"})"));
  std::optional<Command> clear = ParseCommand(R"({"type":"clearSite","tab":2})");
  ASSERT_TRUE(clear);
  EXPECT_EQ(clear->kind, CommandKind::kClearSite);
  EXPECT_FALSE(ParseCommand(R"({"type":"clearSite"})"));
}

TEST(DashiBridgeMessages, PickerAnswers) {
  std::optional<Command> chosen =
      ParseCommand(R"({"type":"answer","id":8,"value":"2026-12-14"})");
  ASSERT_TRUE(chosen);
  ASSERT_TRUE(chosen->answer.value);
  EXPECT_EQ(*chosen->answer.value, "2026-12-14");
  std::optional<Command> dismissed = ParseCommand(R"({"type":"answer","id":8})");
  ASSERT_TRUE(dismissed);
  EXPECT_FALSE(dismissed->answer.value);
}

TEST(DashiBridgeMessages, MediaCarriesEveryField) {
  Media media;
  media.tab = 9;
  media.state = "playing";
  media.title = "Ume season";
  media.artist = "Nights on the coast";
  media.album = "Radio";
  media.artwork = "data:image/png;base64,AAAA";
  media.actions = {"pause", "nextTrack"};
  media.video = true;
  base::DictValue message = Decode(EncodeMedia(media));
  EXPECT_EQ(*message.FindString("type"), "media");
  EXPECT_EQ(*message.FindInt("tab"), 9);
  EXPECT_EQ(*message.FindString("state"), "playing");
  EXPECT_EQ(*message.FindString("title"), "Ume season");
  EXPECT_EQ(*message.FindString("artist"), "Nights on the coast");
  EXPECT_EQ(*message.FindString("album"), "Radio");
  EXPECT_EQ(*message.FindString("artwork"), "data:image/png;base64,AAAA");
  const base::ListValue* actions = message.FindList("actions");
  ASSERT_TRUE(actions);
  ASSERT_EQ(actions->size(), 2u);
  EXPECT_EQ((*actions)[0].GetString(), "pause");
  EXPECT_EQ((*actions)[1].GetString(), "nextTrack");
  EXPECT_EQ(*message.FindBool("video"), true);
  EXPECT_EQ(*message.FindBool("pip"), false);
}

TEST(DashiBridgeMessages, FaviconDataUrl) {
  EXPECT_EQ(FaviconDataUrl({}), "");
  const std::vector<uint8_t> png = {0x89, 'P', 'N', 'G'};
  EXPECT_EQ(FaviconDataUrl(png), "data:image/png;base64,iVBORw==");
}

TEST(DashiBridgeMessages, ParsesCommands) {
  std::optional<Command> go =
      ParseCommand(R"({"type":"go","url":"https://example.com","tab":3})");
  ASSERT_TRUE(go);
  EXPECT_EQ(go->kind, CommandKind::kGo);
  EXPECT_EQ(go->tab, 3);
  EXPECT_EQ(go->url, GURL("https://example.com"));
  EXPECT_FALSE(go->background);

  std::optional<Command> behind = ParseCommand(
      R"({"type":"go","url":"https://example.com","background":true})");
  ASSERT_TRUE(behind);
  EXPECT_FALSE(behind->tab);
  EXPECT_TRUE(behind->background);
  EXPECT_FALSE(behind->asleep);

  // Asleep only behind the shown tab.
  std::optional<Command> asleep = ParseCommand(
      R"({"type":"go","url":"https://example.com","background":true,"asleep":true})");
  ASSERT_TRUE(asleep);
  EXPECT_TRUE(asleep->asleep);
  std::optional<Command> shown =
      ParseCommand(R"({"type":"go","url":"https://example.com","asleep":true})");
  ASSERT_TRUE(shown);
  EXPECT_FALSE(shown->asleep);

  std::optional<Command> back = ParseCommand(R"({"type":"back","tab":4})");
  ASSERT_TRUE(back);
  EXPECT_EQ(back->kind, CommandKind::kBack);

  std::optional<Command> leave =
      ParseCommand(R"({"type":"exitFullscreen","tab":4})");
  ASSERT_TRUE(leave);
  EXPECT_EQ(leave->kind, CommandKind::kExitFullscreen);
  EXPECT_EQ(*leave->tab, 4);

  std::optional<Command> scheme =
      ParseCommand(R"({"type":"colorScheme","scheme":"dark"})");
  ASSERT_TRUE(scheme);
  EXPECT_TRUE(scheme->dark);

  std::optional<Command> mute =
      ParseCommand(R"({"type":"mute","tab":5,"muted":true})");
  ASSERT_TRUE(mute);
  EXPECT_EQ(mute->kind, CommandKind::kMute);
  EXPECT_EQ(*mute->tab, 5);
  EXPECT_TRUE(mute->muted);
  std::optional<Command> unmute =
      ParseCommand(R"({"type":"mute","tab":5,"muted":false})");
  ASSERT_TRUE(unmute);
  EXPECT_FALSE(unmute->muted);

  std::optional<Command> next =
      ParseCommand(R"({"type":"media","tab":6,"action":"nextTrack"})");
  ASSERT_TRUE(next);
  EXPECT_EQ(next->kind, CommandKind::kMedia);
  EXPECT_EQ(*next->tab, 6);
  EXPECT_EQ(next->media_action, "nextTrack");

  std::optional<Command> quit = ParseCommand(R"({"type":"quit"})");
  ASSERT_TRUE(quit);
  EXPECT_EQ(quit->kind, CommandKind::kQuit);
}

TEST(DashiBridgeMessages, Answers) {
  std::optional<Command> menu =
      ParseCommand(R"({"type":"answer","id":4,"choice":"copyLink"})");
  ASSERT_TRUE(menu);
  EXPECT_EQ(menu->kind, CommandKind::kAnswer);
  EXPECT_EQ(menu->answer.id, 4);
  EXPECT_EQ(menu->answer.choice, "copyLink");

  std::optional<Command> select =
      ParseCommand(R"({"type":"answer","id":5,"indices":[2]})");
  ASSERT_TRUE(select);
  EXPECT_EQ(select->answer.indices, std::vector<int>{2});

  std::optional<Command> prompt = ParseCommand(
      R"({"type":"answer","id":6,"accept":true,"text":"toast"})");
  ASSERT_TRUE(prompt);
  EXPECT_EQ(prompt->answer.accept, true);
  EXPECT_EQ(prompt->answer.text, u"toast");

  std::optional<Command> login = ParseCommand(
      R"({"type":"answer","id":7,"username":"tostada","password":"crumbs"})");
  ASSERT_TRUE(login);
  EXPECT_EQ(login->answer.username, u"tostada");
  EXPECT_EQ(login->answer.password, u"crumbs");

  std::optional<Command> allow =
      ParseCommand(R"({"type":"answer","id":8,"decision":"allowOnce"})");
  ASSERT_TRUE(allow);
  EXPECT_EQ(allow->answer.decision, "allowOnce");

  std::optional<Command> dismissed = ParseCommand(R"({"type":"answer","id":9})");
  ASSERT_TRUE(dismissed);
  EXPECT_FALSE(dismissed->answer.choice || dismissed->answer.indices ||
               dismissed->answer.accept || dismissed->answer.username ||
               dismissed->answer.decision);

  EXPECT_FALSE(ParseCommand(R"({"type":"answer"})"));
  EXPECT_FALSE(ParseCommand(R"({"type":"answer","id":1,"indices":[-1]})"));
  EXPECT_FALSE(
      ParseCommand(R"({"type":"answer","id":1,"decision":"forever"})"));
}

TEST(DashiBridgeMessages, Find) {
  std::optional<Command> find = ParseCommand(
      R"({"type":"find","tab":2,"text":"toast","forward":false})");
  ASSERT_TRUE(find);
  EXPECT_EQ(find->kind, CommandKind::kFind);
  EXPECT_EQ(find->text, u"toast");
  EXPECT_FALSE(find->forward);
  EXPECT_FALSE(find->case_sensitive);

  std::optional<Command> stop =
      ParseCommand(R"({"type":"stopFind","tab":2,"activate":true})");
  ASSERT_TRUE(stop);
  EXPECT_EQ(stop->kind, CommandKind::kStopFind);
  EXPECT_TRUE(stop->activate);

  EXPECT_FALSE(ParseCommand(R"({"type":"find","tab":2,"text":""})"));
  EXPECT_FALSE(ParseCommand(R"({"type":"find","text":"x"})"));
  EXPECT_FALSE(ParseCommand(R"({"type":"stopFind"})"));

  base::DictValue result = Decode(EncodeFindResult(2, 5, 1, true));
  EXPECT_EQ(*result.FindString("type"), "findResult");
  EXPECT_EQ(*result.FindInt("tab"), 2);
  EXPECT_EQ(*result.FindInt("matches"), 5);
  EXPECT_EQ(*result.FindInt("active"), 1);
  EXPECT_EQ(*result.FindBool("final"), true);
}

TEST(DashiBridgeMessages, DownloadsAndHistory) {
  std::optional<Command> download =
      ParseCommand(R"({"type":"download","download":"g-1","action":"retry"})");
  ASSERT_TRUE(download);
  EXPECT_EQ(download->kind, CommandKind::kDownload);
  EXPECT_EQ(download->download, "g-1");
  EXPECT_EQ(download->action, "retry");
  EXPECT_FALSE(
      ParseCommand(R"({"type":"download","download":"g-1","action":"rm"})"));
  EXPECT_FALSE(ParseCommand(R"({"type":"download","action":"open"})"));

  std::optional<Command> history = ParseCommand(
      R"({"type":"history","request":7,"text":"cats","max":9000,"before":1.5e12})");
  ASSERT_TRUE(history);
  EXPECT_EQ(history->kind, CommandKind::kHistory);
  EXPECT_EQ(history->request, 7);
  EXPECT_EQ(history->text, u"cats");
  EXPECT_EQ(history->max, 500);
  EXPECT_EQ(history->before, 1.5e12);
  std::optional<Command> recent = ParseCommand(R"({"type":"history","request":1})");
  ASSERT_TRUE(recent);
  EXPECT_EQ(recent->max, 100);
  EXPECT_TRUE(recent->text.empty());
  EXPECT_FALSE(ParseCommand(R"({"type":"history","text":"x"})"));

  std::optional<Command> forget = ParseCommand(
      R"({"type":"historyDelete","urls":["https://a.test/","nope",3]})");
  ASSERT_TRUE(forget);
  ASSERT_EQ(forget->urls.size(), 1u);
  EXPECT_EQ(forget->urls[0], GURL("https://a.test/"));
  EXPECT_FALSE(ParseCommand(R"({"type":"historyDelete","urls":["nope"]})"));

  std::optional<Command> clear =
      ParseCommand(R"({"type":"historyClear","from":1000,"to":2000})");
  ASSERT_TRUE(clear);
  EXPECT_EQ(clear->from, 1000);
  EXPECT_EQ(clear->to, 2000);
  std::optional<Command> all = ParseCommand(R"({"type":"historyClear"})");
  ASSERT_TRUE(all);
  EXPECT_EQ(all->from, 0);
  EXPECT_EQ(all->to, 0);
  EXPECT_FALSE(ParseCommand(R"({"type":"historyClear","from":2000,"to":1000})"));
}

TEST(DashiBridgeMessages, ClearData) {
  std::optional<Command> clear = ParseCommand(
      R"({"type":"clearData","what":["history","cache"],"since":"hour"})");
  ASSERT_TRUE(clear);
  EXPECT_EQ(clear->kind, CommandKind::kClearData);
  EXPECT_EQ(clear->clear, (std::vector<std::string>{"history", "cache"}));
  EXPECT_EQ(clear->since, "hour");

  EXPECT_FALSE(
      ParseCommand(R"({"type":"clearData","what":[],"since":"all"})"));
  EXPECT_FALSE(ParseCommand(
      R"({"type":"clearData","what":["passwords"],"since":"all"})"));
  EXPECT_FALSE(
      ParseCommand(R"({"type":"clearData","what":["cache"],"since":"year"})"));
  EXPECT_FALSE(ParseCommand(R"({"type":"clearData","what":["cache"]})"));
}

TEST(DashiBridgeMessages, DownloadFolder) {
  std::optional<Command> folder = ParseCommand(
      R"({"type":"downloadFolder","path":"/home/someone/Downloads/Toasti"})");
  ASSERT_TRUE(folder);
  EXPECT_EQ(folder->kind, CommandKind::kDownloadFolder);
  EXPECT_EQ(folder->folder.value(), "/home/someone/Downloads/Toasti");
  EXPECT_FALSE(ParseCommand(R"({"type":"downloadFolder"})"));
  EXPECT_FALSE(ParseCommand(R"({"type":"downloadFolder","path":"Downloads"})"));
  EXPECT_FALSE(
      ParseCommand(R"({"type":"downloadFolder","path":"/home/../etc"})"));
}

TEST(DashiBridgeMessages, Bookmarks) {
  BookmarkNode bar{.id = 1, .title = "Bookmarks bar", .folder = true};
  bar.children.push_back({.id = 7,
                          .title = "Docs",
                          .url = "https://docs.example/",
                          .added = 1765400000000});
  BookmarkNode other{.id = 2, .title = "Other bookmarks", .folder = true};
  BookmarkNode mobile{.id = 3, .title = "Mobile bookmarks", .folder = true};
  std::optional<base::DictValue> sent = base::JSONReader::ReadDict(
      EncodeBookmarks(bar, other, mobile), base::JSON_PARSE_RFC);
  ASSERT_TRUE(sent);
  EXPECT_EQ(*sent->FindString("type"), "bookmarks");
  const base::ListValue* children =
      sent->FindDictByDottedPath("bar")->FindList("children");
  ASSERT_TRUE(children);
  ASSERT_EQ(children->size(), 1u);
  const base::DictValue& docs = (*children)[0].GetDict();
  EXPECT_EQ(*docs.FindString("id"), "7");
  EXPECT_EQ(*docs.FindString("url"), "https://docs.example/");
  EXPECT_FALSE(docs.FindList("children"));
  EXPECT_TRUE(sent->FindDictByDottedPath("other")->FindList("children"));

  std::optional<Command> add = ParseCommand(
      R"({"type":"bookmarkAdd","parent":"1","index":0,"title":"Docs",)"
      R"("url":"https://docs.example/","request":4})");
  ASSERT_TRUE(add);
  EXPECT_EQ(add->kind, CommandKind::kBookmarkAdd);
  EXPECT_EQ(add->parent, 1);
  EXPECT_EQ(add->index, 0u);
  EXPECT_EQ(add->title, u"Docs");
  EXPECT_TRUE(add->has_url);
  EXPECT_EQ(add->request, 4);
  std::optional<Command> folder =
      ParseCommand(R"({"type":"bookmarkAdd","parent":"2","title":"Bread"})");
  ASSERT_TRUE(folder);
  EXPECT_FALSE(folder->has_url);
  EXPECT_FALSE(folder->index);

  std::optional<Command> rename =
      ParseCommand(R"({"type":"bookmarkEdit","id":"7","title":"Recipes"})");
  ASSERT_TRUE(rename);
  EXPECT_EQ(rename->bookmark, 7);
  EXPECT_TRUE(rename->has_title);
  EXPECT_FALSE(rename->has_url);
  std::optional<Command> move = ParseCommand(
      R"({"type":"bookmarkMove","id":"7","parent":"2","index":3})");
  ASSERT_TRUE(move);
  EXPECT_EQ(move->parent, 2);
  EXPECT_EQ(move->index, 3u);
  EXPECT_TRUE(ParseCommand(R"({"type":"bookmarkRemove","id":"7"})"));

  std::optional<Command> import = ParseCommand(
      R"({"type":"bookmarkImport","title":"Imported from Arc","items":[)"
      R"({"title":"Docs","url":"https://docs.example/"},)"
      R"({"title":"Bad","url":"not a url"},)"
      R"({"title":"Bread","children":[{"title":"Rye","url":"https://rye.example/"}]}]})");
  ASSERT_TRUE(import);
  EXPECT_EQ(import->parent, 0);
  EXPECT_EQ(import->title, u"Imported from Arc");
  ASSERT_EQ(import->items.size(), 2u);
  EXPECT_EQ(import->items[1].children.size(), 1u);

  EXPECT_FALSE(ParseCommand(R"({"type":"bookmarkAdd","parent":"1"})"));
  EXPECT_FALSE(ParseCommand(R"({"type":"bookmarkAdd","title":"No parent"})"));
  EXPECT_FALSE(ParseCommand(R"({"type":"bookmarkEdit","id":"7"})"));
  EXPECT_FALSE(ParseCommand(R"({"type":"bookmarkRemove","id":"seven"})"));
  EXPECT_FALSE(ParseCommand(R"({"type":"bookmarkRemove","id":"-3"})"));
  EXPECT_FALSE(
      ParseCommand(R"({"type":"bookmarkMove","id":"7","parent":"2","index":-1})"));
  EXPECT_FALSE(ParseCommand(R"({"type":"bookmarkImport","items":[1]})"));
}

TEST(DashiBridgeMessages, HistoryImport) {
  std::optional<Command> import = ParseCommand(
      R"({"type":"historyImport","from":"firefox","request":3,"entries":[)"
      R"({"url":"https://bread.example/","title":"Bread","visits":4,)"
      R"("typed":1,"last":1765400000000},)"
      R"({"url":"about:config","last":1765400000000},)"
      R"({"url":"https://no-time.example/"}]})");
  ASSERT_TRUE(import);
  EXPECT_EQ(import->kind, CommandKind::kHistoryImport);
  EXPECT_EQ(import->source, "firefox");
  EXPECT_EQ(import->request, 3);
  ASSERT_EQ(import->history.size(), 1u);
  EXPECT_EQ(import->history[0].title, u"Bread");
  EXPECT_EQ(import->history[0].visits, 4);
  EXPECT_EQ(import->history[0].typed, 1);
  EXPECT_FALSE(ParseCommand(R"({"type":"historyImport","entries":[]})"));
  EXPECT_FALSE(
      ParseCommand(R"({"type":"historyImport","from":"arc","entries":[1]})"));
}

TEST(DashiBridgeMessages, Extensions) {
  constexpr char kId[] = "abcdefghijklmnopabcdefghijklmnop";
  std::optional<Command> enable = ParseCommand(base::StringPrintf(
      R"({"type":"extensionEnable","id":"%s","enabled":false})", kId));
  ASSERT_TRUE(enable);
  EXPECT_EQ(enable->kind, CommandKind::kExtensionEnable);
  EXPECT_EQ(enable->extension, kId);
  EXPECT_FALSE(enable->enabled);
  std::optional<Command> access = ParseCommand(base::StringPrintf(
      R"({"type":"extensionSiteAccess","id":"%s","access":"onClick"})", kId));
  ASSERT_TRUE(access);
  EXPECT_EQ(access->access, "onClick");
  std::optional<Command> site = ParseCommand(base::StringPrintf(
      R"({"type":"extensionSiteAccess","id":"%s",)"
      R"("site":"https://bread.example/","granted":false})",
      kId));
  ASSERT_TRUE(site);
  EXPECT_EQ(site->url, GURL("https://bread.example/"));
  EXPECT_FALSE(site->enabled);
  std::optional<Command> developer =
      ParseCommand(R"({"type":"extensionDeveloperMode","on":true})");
  ASSERT_TRUE(developer);
  EXPECT_TRUE(developer->enabled);
  std::optional<Command> unpacked = ParseCommand(
      R"({"type":"extensionLoadUnpacked","path":"/home/someone/my-ext"})");
  ASSERT_TRUE(unpacked);
  EXPECT_EQ(unpacked->folder.value(), "/home/someone/my-ext");
  EXPECT_TRUE(ParseCommand(base::StringPrintf(
      R"({"type":"extensionAction","id":"%s","tab":3})", kId)));

  EXPECT_FALSE(ParseCommand(R"({"type":"extensionRemove","id":"short"})"));
  EXPECT_FALSE(ParseCommand(
      R"({"type":"extensionRemove","id":"ABCDEFGHIJKLMNOPABCDEFGHIJKLMNOP"})"));
  EXPECT_FALSE(ParseCommand(base::StringPrintf(
      R"({"type":"extensionAction","id":"%s"})", kId)));
  EXPECT_FALSE(ParseCommand(base::StringPrintf(
      R"({"type":"extensionSiteAccess","id":"%s","access":"always"})", kId)));
  EXPECT_FALSE(ParseCommand(base::StringPrintf(
      R"({"type":"extensionSiteAccess","id":"%s","site":"file:///etc"})",
      kId)));
  EXPECT_FALSE(ParseCommand(
      R"({"type":"extensionLoadUnpacked","path":"relative/ext"})"));
  EXPECT_FALSE(ParseCommand(R"({"type":"extensionDeveloperMode"})"));

  std::optional<Command> crx = ParseCommand(
      R"({"type":"extensionInstallFile","path":"/home/someone/ext.crx"})");
  ASSERT_TRUE(crx);
  EXPECT_EQ(crx->kind, CommandKind::kExtensionInstallFile);
  EXPECT_EQ(crx->folder.value(), "/home/someone/ext.crx");
  EXPECT_TRUE(ParseCommand(
      R"({"type":"extensionInstallFile","path":"/home/someone/EXT.CRX"})"));
  EXPECT_FALSE(ParseCommand(
      R"({"type":"extensionInstallFile","path":"/home/someone/ext.zip"})"));
  EXPECT_FALSE(ParseCommand(
      R"({"type":"extensionInstallFile","path":"ext.crx"})"));
  EXPECT_FALSE(ParseCommand(
      R"({"type":"extensionInstallFile","path":"/home/../etc/ext.crx"})"));
  EXPECT_FALSE(ParseCommand(R"({"type":"extensionInstallFile"})"));
}

TEST(DashiBridgeMessages, SettingsChromeKeeps) {
  std::optional<Command> ask =
      ParseCommand(R"({"type":"downloadAsk","on":true})");
  ASSERT_TRUE(ask);
  EXPECT_EQ(ask->kind, CommandKind::kDownloadAsk);
  EXPECT_TRUE(ask->enabled);
  EXPECT_FALSE(ParseCommand(R"({"type":"downloadAsk"})"));

  EXPECT_EQ(ParseCommand(R"({"type":"sites"})")->kind, CommandKind::kSites);
  std::optional<Command> forget =
      ParseCommand(R"({"type":"forgetSite","site":"bread.example"})");
  ASSERT_TRUE(forget);
  EXPECT_EQ(forget->site, "bread.example");
  EXPECT_TRUE(ParseCommand(R"({"type":"forgetSite","site":"localhost"})"));
  EXPECT_TRUE(ParseCommand(R"({"type":"forgetSite","site":"192.168.1.4"})"));
  for (const char* bad : {"", "Bread.example", "bread.example/x",
                          "a b", "bread.example:8080", "user@bread.example"}) {
    EXPECT_FALSE(ParseCommand(base::StringPrintf(
        R"({"type":"forgetSite","site":"%s"})", bad)))
        << bad;
  }

  std::optional<Command> languages = ParseCommand(
      R"({"type":"languages","languages":["es-419","en-US","zh-Hant","fil"]})");
  ASSERT_TRUE(languages);
  EXPECT_EQ(languages->kind, CommandKind::kLanguages);
  EXPECT_EQ(languages->languages,
            (std::vector<std::string>{"es-419", "en-US", "zh-Hant", "fil"}));
  EXPECT_FALSE(ParseCommand(R"({"type":"languages","languages":[]})"));
  EXPECT_FALSE(ParseCommand(R"({"type":"languages"})"));
  for (const char* bad : {"e", "english", "en_US", "en-", "en-US-x-y-z",
                          "1a", "en-US\n"}) {
    EXPECT_FALSE(ParseCommand(base::StringPrintf(
        R"({"type":"languages","languages":["%s"]})", bad)))
        << bad;
  }
  EXPECT_FALSE(
      ParseCommand(R"({"type":"languages","languages":["en","en"]})"));

  std::optional<Command> off = ParseCommand(R"({"type":"spellCheck","on":false})");
  ASSERT_TRUE(off);
  EXPECT_FALSE(off->enabled);
  EXPECT_FALSE(off->has_languages);
  std::optional<Command> spell = ParseCommand(
      R"({"type":"spellCheck","on":true,"languages":["en-US","es"]})");
  ASSERT_TRUE(spell);
  EXPECT_TRUE(spell->has_languages);
  EXPECT_EQ(spell->languages, (std::vector<std::string>{"en-US", "es"}));
  EXPECT_FALSE(ParseCommand(R"({"type":"spellCheck","languages":["en"]})"));
}

TEST(DashiBridgeMessages, RefusesBadCommands) {
  EXPECT_FALSE(ParseCommand("not json"));
  EXPECT_FALSE(ParseCommand(R"({"type":"teleport","tab":1})"));
  EXPECT_FALSE(ParseCommand(R"({"type":"back"})"));
  EXPECT_FALSE(ParseCommand(R"({"type":"exitFullscreen"})"));
  EXPECT_FALSE(ParseCommand(R"({"type":"mute","muted":true})"));
  EXPECT_FALSE(ParseCommand(R"({"type":"mute","tab":5})"));
  EXPECT_FALSE(ParseCommand(R"({"type":"media","action":"play"})"));
  EXPECT_FALSE(ParseCommand(R"({"type":"media","tab":5})"));
  EXPECT_FALSE(ParseCommand(R"({"type":"media","tab":5,"action":"hangUp"})"));
  EXPECT_FALSE(ParseCommand(R"j({"type":"go","url":"javascript:void 0"})j"));
  EXPECT_FALSE(ParseCommand(R"({"type":"colorScheme","scheme":"blue"})"));
}

TEST(DashiBridgeMessages, PrintTakesALayoutAndAPrinter) {
  EXPECT_EQ(ParseCommand(R"({"type":"printers"})")->kind,
            CommandKind::kPrinters);
  std::optional<Command> options =
      ParseCommand(R"({"type":"printerOptions","printer":"Office"})");
  ASSERT_TRUE(options);
  EXPECT_EQ(options->print.printer, "Office");
  EXPECT_FALSE(ParseCommand(R"({"type":"printerOptions","printer":""})"));

  std::optional<Command> preview = ParseCommand(
      R"({"type":"printPreview","tab":3,"request":7,)"
      R"("paper":{"width":210000,"height":297000},"landscape":true,)"
      R"("margins":{"top":5000,"right":5000,"bottom":5000,"left":5000},)"
      R"("scale":90,"pages":"1-3, 5","color":false,"width":400})");
  ASSERT_TRUE(preview);
  EXPECT_EQ(preview->kind, CommandKind::kPrintPreview);
  EXPECT_EQ(preview->request, 7);
  EXPECT_EQ(preview->print.paper_width, 210000);
  EXPECT_TRUE(preview->print.landscape);
  EXPECT_EQ(preview->print.margins, "custom");
  EXPECT_EQ(preview->print.margin_left, 5000);
  EXPECT_EQ(preview->print.scale, 90);
  EXPECT_EQ(preview->print.pages, "1-3, 5");
  EXPECT_FALSE(preview->print.color);
  EXPECT_EQ(preview->print.preview_width, 400);
  std::optional<Command> plain = ParseCommand(
      R"({"type":"printPreview","tab":3,"paper":{"width":215900,"height":279400}})");
  ASSERT_TRUE(plain);
  EXPECT_EQ(plain->print.margins, "default");
  EXPECT_EQ(plain->print.scale, 100);
  for (const char* bad :
       {R"({"type":"printPreview","paper":{"width":210000,"height":297000}})",
        R"({"type":"printPreview","tab":3})",
        R"({"type":"printPreview","tab":3,"paper":{"width":10,"height":297000}})",
        R"({"type":"printPreview","tab":3,"paper":{"width":210000,"height":297000},"scale":500})",
        R"({"type":"printPreview","tab":3,"paper":{"width":210000,"height":297000},"pages":"1;2"})",
        R"({"type":"printPreview","tab":3,"paper":{"width":210000,"height":297000},"margins":"wide"})",
        R"({"type":"printPreview","tab":3,"paper":{"width":210000,"height":297000},"margins":{"top":200000,"right":0,"bottom":0,"left":0}})"}) {
    EXPECT_FALSE(ParseCommand(bad)) << bad;
  }

  std::optional<Command> print = ParseCommand(
      R"({"type":"print","tab":3,"printer":"Office","copies":2,)"
      R"("collate":false,"duplex":"long","dpi":600,"paper":"iso_a4_210x297mm"})");
  ASSERT_TRUE(print);
  EXPECT_EQ(print->kind, CommandKind::kPrint);
  EXPECT_EQ(print->print.copies, 2);
  EXPECT_FALSE(print->print.collate);
  EXPECT_EQ(print->print.duplex, "long");
  EXPECT_EQ(print->print.dpi, 600);
  EXPECT_EQ(print->print.paper_vendor, "iso_a4_210x297mm");
  std::optional<Command> pdf = ParseCommand(
      R"({"type":"print","tab":3,"printer":"pdf","path":"/home/me/Toast.pdf"})");
  ASSERT_TRUE(pdf);
  EXPECT_EQ(pdf->print.path.value(), "/home/me/Toast.pdf");
  for (const char* bad :
       {R"({"type":"print","printer":"Office"})",
        R"({"type":"print","tab":3,"printer":"Office","copies":0})",
        R"({"type":"print","tab":3,"printer":"Office","duplex":"sideways"})",
        R"({"type":"print","tab":3,"printer":"pdf"})",
        R"({"type":"print","tab":3,"printer":"pdf","path":"Toast.pdf"})",
        R"({"type":"print","tab":3,"printer":"pdf","path":"/home/me/../x.pdf"})",
        R"({"type":"print","tab":3,"printer":"pdf","path":"/home/me/Toast.txt"})"}) {
    EXPECT_FALSE(ParseCommand(bad)) << bad;
  }
}

}  // namespace
TEST(DashiBridgeMessages, ReadingList) {
  base::DictValue message = ReadingListMessage(
      {{"https://a.test/", "A", false, 1000, 1000},
       {"https://b.test/", "B", true, 3000, 4000},
       {"https://c.test/", "C", false, 2000, 2000}});
  EXPECT_EQ(*message.FindString("type"), "readingList");
  const base::ListValue* entries = message.FindList("entries");
  ASSERT_TRUE(entries);
  ASSERT_EQ(entries->size(), 3u);
  // Newest first.
  const base::DictValue& first = (*entries)[0].GetDict();
  EXPECT_EQ(*first.FindString("url"), "https://b.test/");
  EXPECT_EQ(*first.FindString("title"), "B");
  EXPECT_EQ(first.FindBool("read"), true);
  EXPECT_EQ(first.FindDouble("added"), 3000);
  EXPECT_EQ(first.FindDouble("updated"), 4000);
  EXPECT_EQ(*(*entries)[1].GetDict().FindString("url"), "https://c.test/");
  EXPECT_EQ(*(*entries)[2].GetDict().FindString("url"), "https://a.test/");

  std::optional<Command> add = ParseCommand(
      R"({"type":"readingListAdd","url":"https://a.test/p","title":"P"})");
  ASSERT_TRUE(add);
  EXPECT_EQ(add->kind, CommandKind::kReadingListAdd);
  EXPECT_EQ(add->url, GURL("https://a.test/p"));
  EXPECT_EQ(add->title, u"P");
  std::optional<Command> read = ParseCommand(
      R"({"type":"readingListRead","url":"https://a.test/p","read":false})");
  ASSERT_TRUE(read);
  EXPECT_EQ(read->kind, CommandKind::kReadingListRead);
  EXPECT_FALSE(read->enabled);
  std::optional<Command> remove =
      ParseCommand(R"({"type":"readingListRemove","url":"https://a.test/p"})");
  ASSERT_TRUE(remove);
  EXPECT_EQ(remove->kind, CommandKind::kReadingListRemove);
  // Pages only, and an address is needed.
  EXPECT_FALSE(ParseCommand(R"({"type":"readingListAdd","url":"file:///etc"})"));
  EXPECT_FALSE(ParseCommand(R"({"type":"readingListRemove"})"));
  EXPECT_FALSE(
      ParseCommand(R"js({"type":"readingListAdd","url":"javascript:alert(1)"})js"));
}

TEST(DashiBridgeMessages, FileChooserAnswers) {
  std::optional<Command> picked = ParseCommand(
      R"({"type":"answer","id":4,"paths":["/home/a/x.crx","/home/a/y z.txt"]})");
  ASSERT_TRUE(picked);
  ASSERT_TRUE(picked->answer.paths);
  EXPECT_EQ(*picked->answer.paths,
            (std::vector<std::string>{"/home/a/x.crx", "/home/a/y z.txt"}));
  std::optional<Command> dismissed =
      ParseCommand(R"({"type":"answer","id":4})");
  ASSERT_TRUE(dismissed);
  EXPECT_FALSE(dismissed->answer.paths);
  // Absolute paths only, with no way up.
  EXPECT_FALSE(ParseCommand(R"({"type":"answer","id":4,"paths":["x.crx"]})"));
  EXPECT_FALSE(
      ParseCommand(R"({"type":"answer","id":4,"paths":["/home/../etc/x"]})"));
  EXPECT_FALSE(ParseCommand(R"({"type":"answer","id":4,"paths":[3]})"));
}

}  // namespace dashi::bridge
