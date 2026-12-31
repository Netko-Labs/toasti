import { expect, test } from "bun:test";
import { commandItems } from "../src/state/commands.ts";
import { activeTab, reduce } from "../src/state/reduce.ts";
import { stubState } from "../src/state/stub.ts";
import type { BrowserState } from "../src/state/types.ts";

const asking = (state: BrowserState, text: string): BrowserState =>
  reduce(reduce(state, { type: "openCommand", newTab: false }), { type: "query", text });

test("the shown page's clean link, find and source are commands", () => {
  const state = stubState(false);
  const tab = activeTab(state);
  expect(tab?.url.startsWith("https:")).toBe(true);
  const clean = commandItems(asking(state, "clean link"), "dashi").find((item) => item.id === "cleanLink");
  expect(clean?.copy).toBe(tab?.url);
  expect(clean?.action).toEqual({ type: "closeCommand" });
  const find = commandItems(asking(state, "find on page"), "dashi").find((item) => item.id === "find");
  expect([find?.detail, find?.action]).toEqual(["❖F", { type: "openFind" }]);
  const source = commandItems(asking(state, "source"), "dashi").find((item) => item.id === "source");
  expect(source?.action).toEqual({ type: "go", text: `view-source:${tab?.url}`, newTab: true });
});

test("Toasti's own pages have none of them", () => {
  const state = reduce(stubState(false), { type: "openPage", page: "settings" });
  const ids = commandItems(asking(state, "page"), "dashi").map((item) => item.id);
  expect(ids).not.toContain("find");
  expect(ids).not.toContain("source");
});

test("no debug entries without the trace", () => {
  const ids = commandItems(asking(stubState(false), "debug"), "dashi").map((item) => item.id);
  expect(ids.filter((id) => id.startsWith("debug"))).toEqual([]);
});

test("on the Mac only what its engine does is offered", () => {
  const start = stubState(false);
  const state = { ...start, engine: true, spaces: start.spaces.map((space) => ({ ...space, active: space.active && "e1", tabs: space.tabs.map((tab) => tab.id === space.active ? { ...tab, id: "e1" } : tab) })) };
  const ids = (text: string, platform: "mac" | "linux") => commandItems(asking(state, text), platform).map((item) => item.id);
  for (const text of ["zoom", "find on page", "duplicate", "to sleep"]) {
    expect(ids(text, "mac").filter((id) => !id.startsWith("go"))).toEqual([]);
  }
  expect(ids("zoom", "linux")).toContain("zoomIn");
  expect(ids("developer", "mac")).toContain("devtools");
});
