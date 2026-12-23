import { describe, expect, test } from "bun:test";
import type { WindowKeyInfo } from "@mirinjs/metal";
import { engineCommands } from "../src/bridge/commands.ts";
import type { EngineTab } from "../src/bridge/protocol.ts";
import { versionLine } from "../src/shell/AboutPage.tsx";
import { greeting, longDate } from "../src/shell/NewTabPage.tsx";
import { keyAction } from "../src/shell/Shell.tsx";
import { commandItems } from "../src/state/commands.ts";
import { internalPage } from "../src/state/internal.ts";
import { newTabLists, newTabSites } from "../src/state/newtab.ts";
import { activeTab, blankTab, currentSpace, reduce } from "../src/state/reduce.ts";
import { snapshotSession } from "../src/state/session.ts";
import { stubState } from "../src/state/stub.ts";
import type { BrowserState } from "../src/state/types.ts";
import { VERSION } from "../src/version.ts";

const chromeTab = (id: number, url: string, active = false): EngineTab => ({
  id,
  window: 1,
  title: "",
  url,
  loading: false,
  back: false,
  forward: false,
  active,
  favicon: "",
  progress: 1,
  crashed: "",
  target: "",
  audible: false,
  muted: false,
});

const key = (k: string, text?: string, mods: Partial<WindowKeyInfo> = {}): WindowKeyInfo => ({
  key: k,
  ...(text !== undefined ? { text } : {}),
  ctrl: false,
  alt: false,
  shift: false,
  meta: false,
  repeat: false,
  ...mods,
});

describe("the new tab page", () => {
  test("❖T opens the new tab page with the command bar over it, and doesn't stack a second", () => {
    let state = reduce(stubState(), { type: "newTab" });
    const tab = activeTab(state);
    expect(tab?.url).toBe("toasti:newtab");
    expect(tab?.title).toBe("New tab");
    expect(state.command).toMatchObject({ query: "", newTab: true, address: false });
    const count = currentSpace(state).tabs.length;
    state = reduce(reduce(state, { type: "closeCommand" }), { type: "newTab" });
    expect(currentSpace(state).tabs.length).toBe(count);
    expect(keyAction(stubState(), "dashi", key("t", "t", { meta: true }))).toEqual({ type: "newTab" });
  });

  test("going somewhere from it replaces it in place (stub)", () => {
    let state = reduce(stubState(), { type: "newTab" });
    const id = activeTab(state)?.id;
    const count = currentSpace(state).tabs.length;
    state = reduce(state, { type: "go", text: "example.com", newTab: true });
    expect(activeTab(state)).toMatchObject({ id, url: "https://example.com" });
    expect(currentSpace(state).tabs.length).toBe(count);
    expect(blankTab(state)).toBeNull();
  });

  test("a Favorite opened from it takes its place (stub)", () => {
    let state = reduce(stubState(), { type: "newTab" });
    const count = currentSpace(state).tabs.length;
    const pin = state.pins.find((p) => !currentSpace(state).tabs.some((t) => t.url === p.url));
    if (!pin) throw new Error("the stub has a Favorite not open here");
    state = reduce(state, { type: "openPin", pin: pin.id });
    expect(activeTab(state)?.url).toBe(pin.url);
    expect(currentSpace(state).tabs.length).toBe(count);
  });

  test("toasti:settings typed on it becomes that page, and never reaches Chrome", () => {
    let state = reduce(stubState(true), { type: "newTab" });
    const id = activeTab(state)?.id;
    expect(engineCommands(state, { type: "go", text: "toasti:settings", newTab: true })).toEqual([]);
    state = reduce(state, { type: "go", text: "toasti:settings", newTab: true });
    expect(activeTab(state)).toMatchObject({ id, url: "toasti:settings", title: "Settings" });
  });

  test("with Chrome: it stays shown while Chrome reports, and Chrome's new tab replaces it", () => {
    let state = stubState(true);
    state = reduce(state, { type: "engineTabs", tabs: [chromeTab(1, "https://a.example/", true)] });
    state = reduce(state, { type: "newTab" });
    const blank = activeTab(state)?.id as string;
    expect(internalPage(activeTab(state)?.url ?? "")).toBe("newtab");
    // A title change of the tab Chrome still shows doesn't take the page away.
    state = reduce(state, { type: "engineTabs", tabs: [chromeTab(1, "https://a.example/x", true)] });
    expect(activeTab(state)?.id).toBe(blank);
    expect(currentSpace(state).tabs.map((t) => t.id)).toEqual(["e1", blank]);
    // Going somewhere asks Chrome for a new tab, and drops the new tab page.
    const go = { type: "go", text: "b.example", newTab: true } as const;
    expect(engineCommands(state, go)).toEqual([{ type: "go", url: "https://b.example" }]);
    state = reduce(state, go);
    expect(currentSpace(state).tabs.some((t) => t.id === blank)).toBe(false);
    state = reduce(state, {
      type: "engineTabs",
      tabs: [chromeTab(1, "https://a.example/x"), chromeTab(2, "https://b.example/", true)],
    });
    expect(activeTab(state)?.id).toBe("e2");
  });

  test("with Chrome: Chrome showing another tab moves off the page, and closing it is the shell's", () => {
    let state = stubState(true);
    state = reduce(state, { type: "engineTabs", tabs: [chromeTab(1, "https://a.example/", true)] });
    state = reduce(state, { type: "newTab" });
    const blank = activeTab(state)?.id as string;
    expect(engineCommands(state, { type: "close", tab: blank })).toEqual([]);
    const closed = reduce(state, { type: "close", tab: blank });
    expect(currentSpace(closed).tabs.map((t) => t.id)).toEqual(["e1"]);
    state = reduce(state, {
      type: "engineTabs",
      tabs: [chromeTab(1, "https://a.example/"), chromeTab(3, "https://c.example/", true)],
    });
    expect(activeTab(state)?.id).toBe("e3");
    expect(currentSpace(state).tabs.some((t) => t.id === blank)).toBe(true);
  });

  test("the session keeps only Chrome's tabs", () => {
    let state = stubState(true);
    state = reduce(state, { type: "engineTabs", tabs: [chromeTab(1, "https://a.example/", true)] });
    state = reduce(state, { type: "newTab" });
    expect(snapshotSession(state).tabs.map((t) => t.url)).toEqual(["https://a.example/"]);
  });

  test("typing on it opens the command bar with what was typed; ❖L opens it empty", () => {
    const state = reduce(reduce(stubState(), { type: "newTab" }), { type: "closeCommand" });
    expect(keyAction(state, "dashi", key("k", "k"))).toEqual({ type: "openCommand", newTab: true, query: "k" });
    expect(keyAction(state, "dashi", key("escape"))).toBeNull();
    expect(keyAction(stubState(), "dashi", key("k", "k"))).toBeNull();
    const address = reduce(state, { type: "openCommand", newTab: false, address: true });
    expect(address.command).toMatchObject({ query: "", newTab: true, address: false });
    const typed = reduce(state, { type: "openCommand", newTab: true, query: "k" });
    expect(typed.command?.query).toBe("k");
  });

  test("keys typed before the bar's field takes focus go to the query, not lost", () => {
    const opened = reduce(reduce(reduce(stubState(), { type: "newTab" }), { type: "closeCommand" }), {
      type: "openCommand",
      newTab: true,
      query: "k",
    });
    const next = keyAction(opened, "dashi", key("i", "i"));
    expect(next).toEqual({ type: "query", text: "ki" });
    const typed = reduce(opened, next!);
    expect(typed.command?.query).toBe("ki");
    expect(keyAction(typed, "dashi", key("space", " "))).toEqual({ type: "query", text: "ki " });
    // ❖T's empty bar too; Escape still closes, and shortcuts aren't typed.
    const fresh = reduce(stubState(), { type: "newTab" });
    expect(keyAction(fresh, "dashi", key("w", "w"))).toEqual({ type: "query", text: "w" });
    expect(keyAction(fresh, "dashi", key("escape"))).toEqual({ type: "closeCommand" });
    expect(keyAction(fresh, "dashi", { ...key("w", "w"), meta: true })).not.toMatchObject({ type: "query" });
    // On the address (all selected), the field's own typing replaces it: the window leaves it alone.
    const tab = stubState();
    const address = reduce(tab, { type: "openCommand", newTab: false, address: true });
    expect(address.command?.address).toBe(true);
    expect(keyAction(address, "dashi", key("x", "x"))).toBeNull();
  });

  test("the grid: Favorites first, then the sites seen last, one tile per site", () => {
    const base = stubState();
    const seen: BrowserState = {
      ...base,
      spaces: base.spaces.map((space) => ({
        ...space,
        tabs: space.tabs.map((tab) => (tab.id === "ramen" ? { ...tab, lastActive: 50 } : tab.id === "prices" ? { ...tab, lastActive: 40 } : tab)),
      })),
    };
    const sites = newTabSites(seen);
    expect(sites.length).toBeLessThanOrEqual(8);
    expect(sites.length).toBeGreaterThanOrEqual(6);
    expect(sites.slice(0, 4).map((s) => s.name)).toEqual(seen.pins.map((p) => p.title));
    expect(sites[4]).toMatchObject({ name: "Noodlemap", action: { type: "activate", tab: "ramen" } });
    // brothnotes.org is a Favorite already: its tab isn't another tile.
    expect(new Set(sites.map((s) => new URL(s.url).host.replace(/^www\./, ""))).size).toBe(sites.length);
    // Many sites seen: the grid stops at eight plates.
    const many: BrowserState = {
      ...base,
      spaces: base.spaces.map((space, i) =>
        i === 0
          ? { ...space, tabs: [...space.tabs, ...Array.from({ length: 12 }, (_, n) => ({ ...space.tabs[0]!, id: `many-${n}`, url: `https://site${n}.example/`, title: `Site ${n}`, lastActive: 100 + n }))] }
          : space,
      ),
    };
    expect(newTabSites(many)).toHaveLength(8);
    const fresh = { ...stubState(true), pins: [] };
    expect(newTabSites(fresh)).toEqual([]);
    expect(newTabLists(fresh, 0)).toEqual([]);
  });

  test("the lists: Recently closed, and what is open in your other Spaces, each with its Space", () => {
    const base = stubState();
    const state: BrowserState = {
      ...base,
      cleaned: [{ id: "c1", title: "Old", url: "https://old.example/", space: "home", at: 0 }],
      spaces: base.spaces.map((space) =>
        space.id === "work" ? { ...space, tabs: space.tabs.map((tab, i) => ({ ...tab, lastActive: 1000 - i })) } : space,
      ),
    };
    const lists = newTabLists(state, 61 * 60_000);
    expect(lists.map((l) => l.title)).toEqual(["Recently closed", "From your other Spaces"]);
    expect(lists[0]?.rows[0]).toMatchObject({ title: "Old", when: "1 h ago", action: { type: "restoreCleaned", id: "c1" } });
    expect(lists[0]?.more?.label).toBe("Cleaned up · 1 tab");
    expect(lists[1]?.rows.length).toBe(3);
    expect(lists[1]?.rows[0]).toMatchObject({ when: "Work", space: { icon: "briefcase" } });
    expect(lists[1]?.more).toBeUndefined();
  });
});

describe("the greeting and About", () => {
  test("greets by the hour and says the date", () => {
    expect(greeting(new Date(2026, 11, 14, 8, 0))).toBe("Good morning");
    expect(greeting(new Date(2026, 11, 14, 13, 0))).toBe("Good afternoon");
    expect(greeting(new Date(2026, 11, 14, 19, 0))).toBe("Good evening");
    expect(greeting(new Date(2026, 11, 14, 2, 0))).toBe("Good evening");
    expect(longDate(new Date(2026, 11, 14, 19, 0))).toBe("Monday 14 December");
  });

  test("About is Toasti's own page, from Settings and the command bar", () => {
    expect(internalPage("toasti:about")).toBe("about");
    expect(versionLine("158.0.8127.107")).toBe(`Version ${VERSION} · Chromium 158.0.8127.107`);
    let state = reduce(stubState(), { type: "openPage", page: "about" });
    expect(activeTab(state)).toMatchObject({ url: "toasti:about", title: "About Toasti" });
    state = reduce(reduce(stubState(), { type: "openCommand", newTab: false }), { type: "query", text: "about" });
    expect(commandItems(state, "dashi").find((item) => item.id === "about")?.action).toEqual({ type: "openPage", page: "about" });
  });
});
