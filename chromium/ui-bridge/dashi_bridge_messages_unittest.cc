// Copyright 2026 Netko Labs. MIT License (dashi-browser's LICENSE).

#include "chrome/browser/dashi/dashi_bridge_messages.h"

#include <cstdint>
#include <string>
#include <vector>

#include "base/json/json_reader.h"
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

  std::optional<Command> back = ParseCommand(R"({"type":"back","tab":4})");
  ASSERT_TRUE(back);
  EXPECT_EQ(back->kind, CommandKind::kBack);

  std::optional<Command> scheme =
      ParseCommand(R"({"type":"colorScheme","scheme":"dark"})");
  ASSERT_TRUE(scheme);
  EXPECT_TRUE(scheme->dark);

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

TEST(DashiBridgeMessages, RefusesBadCommands) {
  EXPECT_FALSE(ParseCommand("not json"));
  EXPECT_FALSE(ParseCommand(R"({"type":"teleport","tab":1})"));
  EXPECT_FALSE(ParseCommand(R"({"type":"back"})"));
  EXPECT_FALSE(ParseCommand(R"j({"type":"go","url":"javascript:alert(1)"})j"));
  EXPECT_FALSE(ParseCommand(R"({"type":"colorScheme","scheme":"blue"})"));
}

}  // namespace
}  // namespace dashi::bridge
