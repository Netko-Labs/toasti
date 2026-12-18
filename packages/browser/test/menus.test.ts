import { describe, expect, test } from "bun:test";
import { engineCommands } from "../src/bridge/commands.ts";
import type { EngineTab, MenuItem } from "../src/bridge/protocol.ts";
import { tabId } from "../src/state/engine-tabs.ts";
import { type MenuEntry, menuEntries, otherTabs, tabsBelow } from "../src/state/menus.ts";
import { currentSpace, reduce } from "../src/state/reduce.ts";
import { stubState } from "../src/state/stub.ts";

const item = (id: string, enabled = true): MenuItem => ({ id, label: id.toUpperCase(), enabled });
const line: MenuItem = { separator: true };
/** Chrome's page menu, as `dashi_shell_ui.cc` sends it. */
const PAGE: MenuItem[] = [item("back"), item("forward", false), item("reload"), line, item("savePage"), item("find"), item("selectAll"), item("viewSource"), line, item("inspect")];
const ON = { page: "https://example.com/a?utm_source=x", zoom: true, link: "", spaces: true, split: true };
const OFF = { page: null, zoom: false, link: "", spaces: false, split: false };
const names = (entries: MenuEntry[]): string[] => entries.map((e) => (e.kind === "chrome" ? e.id : e.kind));

describe("context menus", () => {
  test("the page's menu adds a clean link and the zoom row, with source and inspect together", () => {
    expect(names(menuEntries(PAGE, "dashi", ON))).toEqual([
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
    expect(names(menuEntries(PAGE, "dashi", OFF))).toEqual([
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
    expect(names(menuEntries(items, "dashi", ON)).slice(-5)).toEqual(["selectAll", "line", "zoom", "line", "inspect"]);
  });

  test("an image's menu keeps Chrome's items, in the shell's words, with nothing added", () => {
    const items = [item("openImageInNewTab"), item("saveImage"), item("copyImage"), item("copyImageAddress"), line, item("inspect")];
    const entries = menuEntries(items, "dashi", ON);
    expect(names(entries)).toEqual(["openImageInNewTab", "saveImage", "copyImage", "copyImageAddress", "line", "inspect"]);
    const first = entries[0];
    expect(first?.kind === "chrome" ? [first.label, first.icon] : null).toEqual(["Open image in new tab", "plus"]);
  });

  /** Chrome's link menu, as `dashi_shell_ui.cc` sends it for a web link. */
  const LINK: MenuItem[] = [item("openLinkInNewTab"), item("openLinkInGlance"), item("openLinkInSplit"), line, item("copyLink"), item("saveLinkAs"), line, item("inspect")];
  const link = "https://example.org/post?utm_source=feed&id=4";

  test("a link's menu, as the board has it: Space and clean link of the link's own", () => {
    const entries = menuEntries(LINK, "dashi", { ...OFF, link, spaces: true, split: true });
    expect(names(entries)).toEqual(["openLinkInNewTab", "openLinkInGlance", "openLinkInSplit", "openInSpace", "line", "copyLink", "cleanLink", "saveLinkAs", "line", "inspect"]);
    expect(entries.find((e) => e.kind === "cleanLink")).toEqual({ kind: "cleanLink", url: link });
    expect(entries.find((e) => e.kind === "openInSpace")).toEqual({ kind: "openInSpace", url: link });
    const glance = entries.find((e) => e.kind === "chrome" && e.id === "openLinkInGlance");
    expect(glance?.kind === "chrome" ? [glance.label, glance.icon, glance.keys] : null).toEqual(["Open in Glance", "eye", "⌥ click"]);
    const glanceLinux = menuEntries(LINK, "linux", { ...OFF, link }).find((e) => e.kind === "chrome" && e.id === "openLinkInGlance");
    expect(glanceLinux?.kind === "chrome" ? glanceLinux.keys : null).toBe("Alt+click");
  });

  test("a full split drops Open in split, one Space drops Open in Space, a link off the web keeps Chrome's", () => {
    expect(names(menuEntries(LINK, "dashi", { ...OFF, link, spaces: true }))).toEqual(["openLinkInNewTab", "openLinkInGlance", "openInSpace", "line", "copyLink", "cleanLink", "saveLinkAs", "line", "inspect"]);
    expect(names(menuEntries(LINK, "dashi", { ...OFF, link }))).toEqual(["openLinkInNewTab", "openLinkInGlance", "line", "copyLink", "cleanLink", "saveLinkAs", "line", "inspect"]);
    const mail = [item("openLinkInNewTab"), line, item("copyLink"), line, item("inspect")];
    expect(names(menuEntries(mail, "dashi", { ...OFF, link: "mailto:a@example.org", spaces: true, split: true }))).toEqual(["openLinkInNewTab", "line", "copyLink", "line", "inspect"]);
  });

  test("the page's clean link is of the page", () => {
    expect(menuEntries(PAGE, "dashi", ON).find((e) => e.kind === "cleanLink")).toEqual({ kind: "cleanLink", url: ON.page });
  });

  test("words, keys and the disabled state", () => {
    const entries = menuEntries(PAGE, "dashi", OFF);
    const find = entries.find((e) => e.kind === "chrome" && e.id === "find");
    expect(find?.kind === "chrome" ? [find.label, find.keys] : null).toEqual(["Find on page", "❖F"]);
    const forward = entries.find((e) => e.kind === "chrome" && e.id === "forward");
    expect(forward?.kind === "chrome" ? forward.enabled : null).toBe(false);
    // An id the shell doesn't know keeps Chrome's label and no icon.
    const odd = menuEntries([item("spellcheck")], "dashi", OFF)[0];
    expect(odd?.kind === "chrome" ? [odd.label, odd.icon] : null).toEqual(["SPELLCHECK", null]);
  });

  test("no line first, last or twice", () => {
    expect(names(menuEntries([line, item("copy"), line, line, item("inspect"), line], "linux", OFF))).toEqual(["copy", "line", "inspect"]);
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

describe("a link opened in another Space", () => {
  const tab = (id: number, url: string): EngineTab => ({
    id,
    window: 1,
    title: "",
    url,
    loading: false,
    back: false,
    forward: false,
    active: id === 1,
    favicon: "",
    progress: 1,
    crashed: "",
    target: "",
    audible: false,
    muted: false,
  });

  test("Chrome opens it behind, and it joins that Space as Chrome reports it", () => {
    let state = reduce({ ...stubState(), engine: true }, { type: "engineTabs", tabs: [tab(1, "https://a.test/")] });
    const other = state.spaces.find((space) => space.id !== state.space && !space.agent);
    if (!other) throw new Error("another Space");
    const action = { type: "openInSpace" as const, url: "https://b.test", space: other.id };
    expect(engineCommands(state, action)).toEqual([{ type: "go", url: "https://b.test", background: true }]);
    state = reduce(state, action);
    state = reduce(state, { type: "engineTabs", tabs: [tab(1, "https://a.test/"), tab(2, "https://b.test/")] });
    expect(state.spaces.find((space) => space.id === other.id)?.tabs.map((t) => t.id)).toContain(tabId(2));
    expect(currentSpace(state).tabs.map((t) => t.id)).not.toContain(tabId(2));
    expect(state.importWaiting).toEqual([]);
  });

  test("on the stub it is added there, behind", () => {
    const state = stubState();
    const other = state.spaces.find((space) => space.id !== state.space && !space.agent);
    if (!other) throw new Error("another Space");
    const after = reduce(state, { type: "openInSpace", url: "https://b.test/", space: other.id });
    const there = after.spaces.find((space) => space.id === other.id);
    expect(there?.tabs.at(-1)?.url).toBe("https://b.test/");
    expect(there?.active).toBe(other.active);
    expect(after.space).toBe(state.space);
  });
});
