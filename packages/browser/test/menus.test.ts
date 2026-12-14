import { describe, expect, test } from "bun:test";
import type { MenuItem } from "../src/bridge/protocol.ts";
import { type MenuEntry, menuEntries, otherTabs, tabsBelow } from "../src/state/menus.ts";
import { reduce } from "../src/state/reduce.ts";
import { stubState } from "../src/state/stub.ts";

const item = (id: string, enabled = true): MenuItem => ({ id, label: id.toUpperCase(), enabled });
const line: MenuItem = { separator: true };
/** Chrome's page menu, as `dashi_shell_ui.cc` sends it. */
const PAGE: MenuItem[] = [item("back"), item("forward", false), item("reload"), line, item("savePage"), item("find"), item("selectAll"), item("viewSource"), line, item("inspect")];
const names = (entries: MenuEntry[]): string[] => entries.map((e) => (e.kind === "chrome" ? e.id : e.kind));

describe("context menus", () => {
  test("the page's menu adds a clean link and the zoom row, with source and inspect together", () => {
    expect(names(menuEntries(PAGE, "dashi", { cleanLink: true, zoom: true }))).toEqual([
      "back",
      "forward",
      "reload",
      "line",
      "cleanLink",
      "savePage",
      "find",
      "selectAll",
      "line",
      "zoom",
      "line",
      "viewSource",
      "inspect",
    ]);
  });

  test("without a web page or zoom, Chrome's items alone", () => {
    expect(names(menuEntries(PAGE, "dashi", { cleanLink: false, zoom: false }))).toEqual([
      "back",
      "forward",
      "reload",
      "line",
      "savePage",
      "find",
      "selectAll",
      "viewSource",
      "inspect",
    ]);
  });

  test("a page without View source puts the zoom row before Inspect", () => {
    const items = PAGE.filter((i) => !("id" in i) || i.id !== "viewSource");
    expect(names(menuEntries(items, "dashi", { cleanLink: true, zoom: true })).slice(-5)).toEqual(["selectAll", "line", "zoom", "line", "inspect"]);
  });

  test("link and image menus keep Chrome's items, in the shell's words, with nothing added", () => {
    const items = [item("openLinkInNewTab"), item("copyLink"), line, item("openImageInNewTab"), item("saveImage"), item("copyImage"), item("copyImageAddress"), line, item("inspect")];
    const entries = menuEntries(items, "dashi", { cleanLink: true, zoom: true });
    expect(names(entries)).toEqual(["openLinkInNewTab", "copyLink", "line", "openImageInNewTab", "saveImage", "copyImage", "copyImageAddress", "line", "inspect"]);
    const first = entries[0];
    expect(first?.kind === "chrome" ? [first.label, first.icon] : null).toEqual(["Open in new tab", "plus"]);
  });

  test("words, keys and the disabled state", () => {
    const entries = menuEntries(PAGE, "dashi", { cleanLink: false, zoom: false });
    const find = entries.find((e) => e.kind === "chrome" && e.id === "find");
    expect(find?.kind === "chrome" ? [find.label, find.keys] : null).toEqual(["Find on page", "❖F"]);
    const forward = entries.find((e) => e.kind === "chrome" && e.id === "forward");
    expect(forward?.kind === "chrome" ? forward.enabled : null).toBe(false);
    // An id the shell doesn't know keeps Chrome's label and no icon.
    const odd = menuEntries([item("spellcheck")], "dashi", { cleanLink: false, zoom: false })[0];
    expect(odd?.kind === "chrome" ? [odd.label, odd.icon] : null).toEqual(["SPELLCHECK", null]);
  });

  test("no line first, last or twice", () => {
    expect(names(menuEntries([line, item("copy"), line, line, item("inspect"), line], "linux", { cleanLink: false, zoom: false }))).toEqual(["copy", "line", "inspect"]);
  });
});

describe("closing from the tab menu", () => {
  const tabs = [
    { id: "p", pinned: true },
    { id: "f", folder: "f1" },
    { id: "a" },
    { id: "b" },
    { id: "c" },
  ];
  test("tabs below are Today's after this one", () => {
    expect(tabsBelow(tabs, "a").map((t) => t.id)).toEqual(["b", "c"]);
    expect(tabsBelow(tabs, "c")).toEqual([]);
    expect(tabsBelow(tabs, "p")).toEqual([]);
  });
  test("other tabs leave pinned tabs and folders", () => {
    expect(otherTabs(tabs, "b").map((t) => t.id)).toEqual(["a", "c"]);
  });
});

test("New folder from the sidebar makes an empty one in the shown Space", () => {
  const state = stubState(false);
  const before = state.spaces.find((s) => s.id === state.space)?.folders.length ?? 0;
  const after = reduce(state, { type: "newFolder", tabs: [] });
  expect(after.spaces.find((s) => s.id === state.space)?.folders.length).toBe(before + 1);
});
