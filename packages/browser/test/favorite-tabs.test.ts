/** A Favorite keeps its own tab, wherever the tab goes, as a pinned tab does. */
import { expect, test } from "bun:test";
import { engineCommands } from "../src/bridge/commands.ts";
import type { EngineTab } from "../src/bridge/protocol.ts";
import { ENGINE_NEW_TAB } from "../src/state/internal.ts";
import { awayFromHome, favoritePlaying, favoriteTab, sidebarTabs } from "../src/state/favorites.ts";
import { activeTab, currentSpace, reduce } from "../src/state/reduce.ts";
import { parseSession, restoredPlaces, snapshotSession } from "../src/state/session.ts";
import { CLEANUP_MS, idleTabs } from "../src/state/spaces.ts";
import { stubState } from "../src/state/stub.ts";
import type { BrowserState, Pin } from "../src/state/types.ts";

const MAIL: Pin = { id: "mail", title: "Mail", url: "https://mail.example/" };
const page = (id: number, url: string, more: Partial<EngineTab> = {}): EngineTab => ({
  id, window: 1, url, title: url, favicon: "", active: false, loading: false, progress: 1, back: false, forward: false,
  crashed: "", audible: false, muted: false, target: "", ...more,
});
const report = (state: BrowserState, ...tabs: EngineTab[]) => reduce(state, { type: "engineTabs", tabs });
const news = page(1, "https://news.example/");
const start = () => report({ ...stubState(true), pins: [MAIL] }, { ...news, active: true });
const opened = () => report(reduce(start(), { type: "openPin", pin: "mail" }), news, page(2, MAIL.url, { active: true }));
const own = (state: BrowserState) => favoriteTab(currentSpace(state), MAIL)?.id;
const rows = (state: BrowserState) => sidebarTabs(currentSpace(state), state.pins).map((tab) => tab.id);

test("going to other pages, on its site or off it, stays in the tile", () => {
  let state = opened();
  for (const url of ["https://mail.example/inbox/42", "https://elsewhere.example/"]) {
    state = report(state, news, page(2, url, { active: true }));
    expect(own(state)).toBe("e2");
    expect(rows(state)).toEqual(["e1"]);
    expect(engineCommands(state, { type: "openPin", pin: "mail" })).toEqual([{ type: "activate", tab: 2 }]);
  }
  expect(engineCommands(state, { type: "go", text: "https://a.example/", newTab: false })).toEqual([{ type: "go", url: "https://a.example/", tab: 2 }]);
});

test("a site that redirects at once still gets the tile, and later tabs don't", () => {
  const waiting = report(reduce(start(), { type: "openPin", pin: "mail" }), news);
  let state = report(waiting, news, page(2, "https://login.example/?to=mail", { active: true }));
  expect(own(state)).toBe("e2");
  state = report(state, news, page(2, "https://mail.example/u/0"), page(3, MAIL.url, { active: true }));
  expect(own(state)).toBe("e2");
  expect(rows(state)).toEqual(["e1", "e3"]);
});

test("back to its page, or this page instead", () => {
  const away = report(opened(), news, page(2, "https://mail.example/inbox/42", { active: true, title: "Letter" }));
  expect(awayFromHome(activeTab(away)!, away.pins)).toBe(true);
  expect(engineCommands(away, { type: "backToPinned", tab: "e2" })).toEqual([{ type: "activate", tab: 2 }, { type: "go", url: MAIL.url, tab: 2 }]);
  const here = reduce(away, { type: "pinHere", tab: "e2" });
  expect(here.pins).toEqual([{ id: "mail", title: "Letter", url: "https://mail.example/inbox/42" }]);
  expect(own(here)).toBe("e2");
});

test("a restart gives the tab back to its tile, on the page it was on", () => {
  const before = report(opened(), news, page(2, "https://mail.example/inbox/42", { active: true }));
  const saved = parseSession(JSON.stringify(snapshotSession(before)));
  const tabs = [page(7, "https://news.example/"), page(8, "https://mail.example/inbox/42", { active: true })];
  const homes = restoredPlaces(saved, tabs, before.spaces.map((space) => space.id));
  const after = reduce({ ...stubState(true), pins: [MAIL] }, { type: "engineTabs", tabs, homes, start: true });
  expect(own(after)).toBe("e8");
  expect(rows(after)).toEqual(["e7"]);
});

test("a session from before Favorites had tabs gives the tile the one on its page", () => {
  const tabs = [page(7, "https://mail.example/", { active: true }), page(8, "https://mail.example/")];
  const after = reduce({ ...stubState(true), pins: [{ ...MAIL, url: "https://mail.example" }] }, { type: "engineTabs", tabs, start: true });
  expect(own(after)).toBe("e7");
  expect(rows(after)).toEqual(["e8"]);
});

test("closing it leaves the tile, also when it was Chrome's last tab", () => {
  const closed = report(opened(), { ...news, active: true });
  expect(own(closed)).toBeUndefined();
  expect(closed.pins).toEqual([MAIL]);
  const alone = report(opened(), page(2, MAIL.url, { active: true }));
  const emptied = report(alone, page(2, ENGINE_NEW_TAB, { active: true }));
  expect(own(emptied)).toBeUndefined();
});

test("moved to another Space it is a plain tab, and it is never cleaned up", () => {
  const state = opened();
  const idle = { ...state, spaces: state.spaces.map((space) => ({ ...space, cleanup: "1d" as const, active: null, tabs: space.tabs.map((tab) => ({ ...tab, lastActive: 1 })) })) };
  expect(idleTabs(idle, CLEANUP_MS["1d"] + 2).map(({ tab }) => tab.id)).toEqual(["e1"]);
  const moved = reduce(state, { type: "moveTabs", tabs: ["e2"], space: "work" });
  expect(moved.spaces.find((space) => space.id === "work")?.tabs[0]).not.toHaveProperty("favorite");
});

test("its speaker is its own tab's, and stays while muted", () => {
  const other = page(1, "https://mail.example/", { audible: true });
  let state = report(opened(), other, page(2, MAIL.url, { active: true }));
  expect(favoritePlaying(state, MAIL)).toBeUndefined();
  state = report(state, other, page(2, "https://mail.example/call", { active: true, muted: true }));
  expect(favoritePlaying(state, MAIL)?.id).toBe("e2");
});

test("from a new tab, a press on the tile goes back to where it was", () => {
  const deep = page(2, "https://mail.example/deep", { active: true });
  // Chromium still shows the Favorite under Toasti's own page.
  const state = reduce(report(opened(), news, deep), { type: "newTab" });
  expect(activeTab(state)?.id).not.toBe("e2");
  expect(engineCommands(state, { type: "openPin", pin: "mail" })).toEqual([{ type: "activate", tab: 2 }]);
  expect(activeTab(report(reduce(state, { type: "openPin", pin: "mail" }), news, deep))?.id).toBe("e2");
});
