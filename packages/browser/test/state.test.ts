import { describe, expect, test } from "bun:test";
import { detectPlatform, holdsShortcutKey, shortcutLabel } from "../src/platform.ts";
import { readable, SEARCH, showAddress, titleFor, toUrl } from "../src/state/address.ts";
import { commandItems } from "../src/state/commands.ts";
import { activeTab, currentSpace, reduce } from "../src/state/reduce.ts";
import { stubState } from "../src/state/stub.ts";
import type { BrowserState } from "../src/state/types.ts";
import { keyAction } from "../src/shell/Shell.tsx";

const key = (k: string, mods: Partial<{ ctrl: boolean; meta: boolean; alt: boolean; shift: boolean }> = {}) => ({
  key: k,
  ctrl: false,
  meta: false,
  alt: false,
  shift: false,
  repeat: false,
  ...mods,
});

describe("toUrl", () => {
  test("keeps addresses, completes hosts, searches the rest", () => {
    expect(toUrl("https://example.com/a")).toBe("https://example.com/a");
    expect(toUrl("example.com")).toBe("https://example.com");
    expect(toUrl("docs.example/metal?x=1")).toBe("https://docs.example/metal?x=1");
    expect(toUrl("localhost:3000")).toBe("http://localhost:3000");
    expect(toUrl("dashi://browser/move")).toBe("dashi://browser/move");
    expect(toUrl("dashi stock recipe")).toBe(`${SEARCH}dashi%20stock%20recipe`);
    expect(toUrl("  ")).toBeNull();
  });

  test("shows the host, then the rest", () => {
    expect(showAddress("https://trails.example/sierra-loop")).toEqual({
      secure: true,
      host: "trails.example",
      rest: "/sierra-loop",
    });
    expect(showAddress("http://localhost:3000/").rest).toBe("");
    expect(titleFor(`${SEARCH}dashi%20stock`)).toBe("dashi stock");
  });
});

describe("platform", () => {
  test("finds Dashi, and the shortcut key for each", () => {
    expect(detectPlatform({ XDG_CURRENT_DESKTOP: "Dashi" }, "linux")).toBe("dashi");
    expect(detectPlatform({ XDG_CURRENT_DESKTOP: "KDE" }, "linux")).toBe("linux");
    expect(detectPlatform({}, "darwin")).toBe("mac");
    expect(shortcutLabel("dashi", "l")).toBe("❖L");
    expect(shortcutLabel("windows", "t")).toBe("Ctrl+T");
    expect(holdsShortcutKey("mac", key("l", { meta: true }))).toBe(true);
    expect(holdsShortcutKey("linux", key("l", { meta: true }))).toBe(false);
    expect(holdsShortcutKey("linux", key("l", { ctrl: true }))).toBe(true);
  });
});

describe("reduce", () => {
  test("closing the active tab shows the one after it, then the one before", () => {
    let state = stubState();
    state = reduce(state, { type: "activate", tab: "miso" });
    state = reduce(state, { type: "close", tab: "miso" });
    expect(activeTab(state)?.id).toBe("knife");
    state = reduce(state, { type: "close", tab: "knife" });
    expect(activeTab(state)?.id).toBe("ume");
  });

  test("a Space can be emptied, and going somewhere then opens a tab", () => {
    let state = reduce(stubState(), { type: "switchSpace", space: "weekend" });
    state = reduce(state, { type: "close", tab: "ramen" });
    expect(activeTab(state)).toBeNull();
    state = reduce(state, { type: "go", text: "example.com", newTab: false });
    expect(activeTab(state)).toMatchObject({ url: "https://example.com", title: "example.com" });
  });

  test("going somewhere navigates the tab, or opens a new one", () => {
    // An engine picked (none is, until first run or the first search asks).
    const picked = reduce(stubState(), { type: "setPrefs", prefs: { search: "duckduckgo" } });
    let state = reduce(picked, { type: "go", text: "example.com", newTab: false });
    expect(currentSpace(state).tabs).toHaveLength(5);
    expect(activeTab(state)?.url).toBe("https://example.com");
    state = reduce(state, { type: "go", text: "dashi", newTab: true });
    expect(currentSpace(state).tabs).toHaveLength(6);
    expect(activeTab(state)?.title).toBe("dashi");
  });

  test("activating a tab in another Space goes to that Space, and closes the command bar", () => {
    let state = reduce(stubState(), { type: "openCommand", newTab: false });
    state = reduce(state, { type: "activate", tab: "release" });
    expect(state.space).toBe("work");
    expect(state.command).toBeNull();
  });

  test("a pin goes to its open tab, or opens one", () => {
    let state = reduce(stubState(), { type: "openPin", pin: "tide" });
    const opened = activeTab(state);
    expect(opened).toMatchObject({ url: "https://tides.example", favicon: "mark:tide" });
    state = reduce(state, { type: "activate", tab: "stock" });
    state = reduce(state, { type: "openPin", pin: "tide" });
    expect(activeTab(state)?.id).toBe(opened?.id);
    expect(currentSpace(state).tabs).toHaveLength(6);
  });

  test("the selection wraps", () => {
    let state: BrowserState = reduce(stubState(), { type: "openCommand", newTab: false });
    state = reduce(state, { type: "select", by: -1, count: 4 });
    expect(state.command?.selected).toBe(3);
  });
});

describe("command bar", () => {
  test("offers the typed address first, then matching tabs everywhere", () => {
    let state = reduce(stubState(), { type: "openCommand", newTab: false });
    state = reduce(state, { type: "query", text: "notes" });
    const items = commandItems(state, "dashi");
    expect(items[0]).toMatchObject({ group: "Go", label: "Search for “notes”", detail: "This tab" });
    expect(items.filter((item) => item.group === "Tabs").map((item) => item.detail)).toEqual([
      "Switch to tab",
      "Work",
    ]);
  });

  test("every action it offers puts it away; New tab keeps it, over the new tab page", () => {
    for (const sidebar of ["pinned", "hidden"] as const) {
      for (const query of ["", "sidebar", "theme", "space", "history", "settings", "customize", "close", "move", "notes"]) {
        let state = reduce({ ...stubState(), sidebar }, { type: "openCommand", newTab: false });
        if (query) state = reduce(state, { type: "query", text: query });
        for (const item of commandItems(state, "dashi")) {
          const after = reduce(state, item.action);
          // Some open the bar again in another mode (Move this tab to…, Cleaned up tabs).
          const stays = after.command !== null && after.command.mode === state.command?.mode;
          expect({ label: item.label, stays }).toEqual({ label: item.label, stays: item.action.type === "newTab" });
        }
      }
    }
  });

  test("with nothing typed: this Space's tabs and the actions", () => {
    const state = reduce(stubState(), { type: "openCommand", newTab: false });
    const items = commandItems(state, "linux");
    expect(items.some((item) => item.group === "Go")).toBe(false);
    expect(items.find((item) => item.id === "new")?.detail).toBe("Ctrl+T");
    expect(items.length).toBeLessThanOrEqual(8);
  });
});

describe("keys", () => {
  test("shortcuts take the platform's key", () => {
    const state = stubState();
    expect(keyAction(state, "dashi", key("l", { meta: true }))).toEqual({ type: "openCommand", newTab: false, address: true });
    // Dashi's compositor hands ❖L to an app outside its kit as Ctrl+L: the same shortcut.
    expect(keyAction(state, "dashi", key("l", { ctrl: true }))).toEqual({ type: "openCommand", newTab: false, address: true });
    expect(keyAction(state, "dashi", key("l", { ctrl: true, meta: true }))).toBeNull();
    expect(keyAction(state, "mac", key("l", { ctrl: true }))).toBeNull();
    expect(keyAction(state, "windows", key("w", { ctrl: true }))).toEqual({ type: "close", tab: "stock" });
    expect(keyAction(state, "mac", key("tab", { ctrl: true, shift: true }))).toEqual({ type: "cycle", by: -1 });
  });

  test("Escape and the arrows drive an open command bar", () => {
    const state = reduce(stubState(), { type: "openCommand", newTab: false });
    expect(keyAction(state, "dashi", key("escape"))).toEqual({ type: "closeCommand" });
    expect(keyAction(state, "dashi", key("down"))).toMatchObject({ type: "select", by: 1 });
  });
});

describe("the address, edited in the command bar", () => {
  test("opens on the tab's whole address, and Enter takes this tab there", () => {
    const start = stubState();
    const tab = activeTab(start);
    if (!tab) throw new Error("the stub has a tab");
    let state = reduce(start, { type: "openCommand", newTab: false, address: true, mode: "go" });
    expect(state.command).toEqual({ query: tab.url, selected: 0, newTab: false, address: true, mode: "go" });
    state = reduce(state, { type: "query", text: "example.com/new" });
    const go = commandItems(state, "dashi")[0];
    expect(go).toMatchObject({ id: "go", detail: "This tab", action: { type: "go", newTab: false } });
    if (!go) throw new Error("a Go item");
    const count = currentSpace(state).tabs.length;
    state = reduce(state, go.action);
    expect(state.command).toBeNull();
    expect(currentSpace(state).tabs.length).toBe(count);
    expect(activeTab(state)).toMatchObject({ id: tab.id, url: "https://example.com/new" });
  });

  test("Escape closes it and changes nothing; ❖T still opens a new tab's bar", () => {
    const start = stubState();
    const open = reduce(start, { type: "openCommand", newTab: false, address: true, mode: "go" });
    const escape = keyAction(open, "dashi", key("escape"));
    expect(escape).toEqual({ type: "closeCommand" });
    if (!escape) throw new Error("an action");
    const closed = reduce(open, escape);
    expect(closed.spaces).toEqual(start.spaces);
    expect(closed.command).toBeNull();
    const fresh = reduce(start, { type: "openCommand", newTab: true });
    expect(fresh.command).toEqual({ query: "", selected: 0, newTab: true, address: false, mode: "go" });
  });

  test("with no tab it is a plain bar", () => {
    const empty = { ...stubState(), spaces: stubState().spaces.map((space) => ({ ...space, tabs: [], active: null })) };
    expect(reduce(empty, { type: "openCommand", newTab: false, address: true }).command).toMatchObject({
      query: "",
      address: false,
    });
  });
});

describe("readable addresses", () => {
  test("escaped letters show as themselves; ASCII escapes, spaces and invisible characters stay escaped", () => {
    expect(showAddress("https://en.wikipedia.org/wiki/Bogot%C3%A1").rest).toBe("/wiki/Bogotá");
    expect(readable("/wiki/%E6%9D%B1%E4%BA%AC?q=caf%C3%A9")).toBe("/wiki/東京?q=café");
    expect(readable("/a%2Fb%20c")).toBe("/a%2Fb%20c");
    // A right-to-left override, a zero-width space and a no-break space could disguise the address.
    expect(readable("/x%E2%80%AEy%E2%80%8Bz%C2%A0")).toBe("/x%E2%80%AEy%E2%80%8Bz%C2%A0");
    expect(readable("/broken%C3")).toBe("/broken%C3");
  });
});
