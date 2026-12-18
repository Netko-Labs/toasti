import { describe, expect, test } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { focusShownPage } from "../src/agents/page-focus.ts";
import { reduce } from "../src/state/reduce.ts";
import { stubState } from "../src/state/stub.ts";
import { desktopHolds, TV_KEYS_START, TV_START_STATE, touchUse, tvKey, tvPassKeys, tvPressOf, tvScreen, tvSuggestions, type TvKeyInfo, type TvPress, type TvState, typingAt, typingMove } from "../src/state/tv.ts";
import { dropLast, TV_KEY_COLUMNS, TV_KEY_ROWS, TV_KEY_SPANS, tvTyped } from "../src/state/tv-keys.ts";
import { showStart, TV_TAB_COLUMNS, tvMenu, tvTabCards } from "../src/state/tv-menu.ts";
import { plainRow, ringIn, ringMove, ringWindow } from "../src/state/tv-ring.ts";
import { hostOf, startRows, TV_START, TV_START_WIDE, tvFavorites, tvStart, tvTabs } from "../src/state/tv-start.ts";
import { TV_ZOOMS } from "../src/state/tv-zoom.ts";
import { prepareDefaultZoom, preferencesFile, tvZoomMark, zoomLevel } from "../src/startup.ts";
import type { Action, BrowserState } from "../src/state/types.ts";
import { DASHI_TV_FILE, isDashiTv, tvMode } from "../src/tv-mode.ts";

const move = (direction: "up" | "down" | "left" | "right"): TvPress => ({ kind: "move", direction });
const CHOOSE: TvPress = { kind: "choose", held: false };
const BACK: TvPress = { kind: "back", held: false };
const apply = (state: BrowserState, actions: readonly Action[]): BrowserState => actions.reduce(reduce, state);
/** A press as the shell runs it: the TV's state, and the browser's after its actions. */
function press(state: BrowserState, tv: TvState, key: TvPress): { state: BrowserState; tv: TvState } {
  const step = tvKey(state, tv, key, "dashi");
  return { state: apply(state, step.actions), tv: step.tv };
}
/** The stub with a blank tab shown: Start. */
const atStart = (): BrowserState => apply(stubState(false), showStart(stubState(false)));

describe("when TV mode is on", () => {
  const no = (): boolean => false;
  const yes = (path: string): boolean => path === DASHI_TV_FILE;
  test("on a Dashi TV: the variable, else the file Dashi's TV package installs", () => {
    expect(isDashiTv({}, no)).toBe(false);
    expect(isDashiTv({}, yes)).toBe(true);
    expect(isDashiTv({ DASHI_TV: "1" }, no)).toBe(true);
    expect(isDashiTv({ DASHI_TV: "0" }, yes)).toBe(false);
  });
  test("--tv and --no-tv say it over the machine; the last one wins", () => {
    expect(tvMode([], {}, no)).toBe(false);
    expect(tvMode(["--tv"], {}, no)).toBe(true);
    expect(tvMode(["--no-tv"], { DASHI_TV: "1" }, yes)).toBe(false);
    expect(tvMode(["--no-tv", "--tv"], {}, no)).toBe(true);
    expect(tvMode(["--dark"], {}, yes)).toBe(true);
  });
});

describe("the remote's keys", () => {
  const key = (name: string, more: Partial<TvKeyInfo> = {}): TvKeyInfo => ({ key: name, ctrl: false, alt: false, meta: false, repeat: false, ...more });
  test("the arrows move, Enter is Center, Escape is Back, and a key kept down is held", () => {
    expect(tvPressOf(key("left"))).toEqual({ kind: "move", direction: "left" });
    expect(tvPressOf(key("enter"))).toEqual({ kind: "choose", held: false });
    expect(tvPressOf(key("enter", { repeat: true }))).toEqual({ kind: "choose", held: true });
    expect(tvPressOf(key("escape", { repeat: true }))).toEqual({ kind: "back", held: true });
    expect(tvPressOf(key("backspace"))).toEqual({ kind: "erase" });
    expect(tvPressOf(key("f10"))).toEqual({ kind: "menu" });
  });
  test("a keyboard's letters are text, and a chord is never the TV's", () => {
    expect(tvPressOf(key("m", { text: "m" }))).toEqual({ kind: "text", text: "m" });
    expect(tvPressOf(key("v", { ctrl: true, pasted: "miso" }))).toEqual({ kind: "other" });
    expect(tvPressOf(key("t", { ctrl: true, text: "t" }))).toEqual({ kind: "other" });
    expect(tvPressOf(key("tab", { text: "\t" }))).toEqual({ kind: "other" });
    expect(tvPressOf(key("f5"))).toEqual({ kind: "other" });
  });
});

describe("the ring", () => {
  // A wide row over five tiles over three.
  const rows = [[5], plainRow(5), plainRow(3)];
  test("sideways stays in its row and stops at the ends", () => {
    expect(ringMove(rows, { row: 1, column: 0 }, "left")).toEqual({ row: 1, column: 0 });
    expect(ringMove(rows, { row: 1, column: 3 }, "right")).toEqual({ row: 1, column: 4 });
    expect(ringMove(rows, { row: 1, column: 4 }, "right")).toEqual({ row: 1, column: 4 });
    expect(ringMove(rows, { row: 0, column: 0 }, "right")).toEqual({ row: 0, column: 0 });
  });
  test("up and down go to the cell that lies over or under this one's start", () => {
    expect(ringMove(rows, { row: 0, column: 0 }, "down")).toEqual({ row: 1, column: 0 });
    expect(ringMove(rows, { row: 1, column: 3 }, "up")).toEqual({ row: 0, column: 0 });
    expect(ringMove(rows, { row: 1, column: 1 }, "down")).toEqual({ row: 2, column: 1 });
    // A shorter row: the last cell there.
    expect(ringMove(rows, { row: 1, column: 4 }, "down")).toEqual({ row: 2, column: 2 });
    expect(ringMove(rows, { row: 2, column: 2 }, "down")).toEqual({ row: 2, column: 2 });
    expect(ringMove(rows, { row: 0, column: 0 }, "up")).toEqual({ row: 0, column: 0 });
  });
  test("spans count: under a key two wide is the key that starts where it does", () => {
    expect(ringMove(TV_KEY_SPANS, { row: 3, column: 7 }, "down")).toEqual({ row: 4, column: 2 });
    expect(ringMove(TV_KEY_SPANS, { row: 4, column: 1 }, "up")).toEqual({ row: 3, column: 2 });
    expect(ringMove(TV_KEY_SPANS, { row: 4, column: 3 }, "up")).toEqual({ row: 3, column: 8 });
  });
  test("an empty row is stepped over, and a ring past the end comes back in", () => {
    expect(ringMove([plainRow(2), [], plainRow(2)], { row: 0, column: 1 }, "down")).toEqual({ row: 2, column: 1 });
    expect(ringMove([plainRow(2), []], { row: 0, column: 1 }, "down")).toEqual({ row: 0, column: 1 });
    expect(ringIn(rows, { row: 9, column: 9 })).toEqual({ row: 2, column: 2 });
    expect(ringIn([], { row: 3, column: 3 })).toEqual({ row: 0, column: 0 });
  });
  test("the rows in sight follow the ring", () => {
    expect(ringWindow(0, 0, 6, 2)).toBe(0);
    expect(ringWindow(0, 2, 6, 2)).toBe(1);
    expect(ringWindow(3, 1, 6, 2)).toBe(1);
    expect(ringWindow(9, 5, 6, 2)).toBe(4);
  });
});

describe("the keys", () => {
  test("every row is ten columns wide", () => {
    for (const spans of TV_KEY_SPANS) expect(spans.reduce((sum, span) => sum + span, 0)).toBe(TV_KEY_COLUMNS);
    expect(TV_KEY_ROWS.map((row) => row.length)).toEqual([10, 10, 10, 10, 4]);
    expect(TV_KEY_ROWS.flat().filter((key) => key.kind === "text").map((key) => (key.kind === "text" ? key.text : "")).join("")).toBe(
      "1234567890abcdefghijklmnopqrstuvwxyz./-:.com",
    );
  });
  test("a key types, space is not doubled or first, delete takes one, Go types nothing", () => {
    const key = (row: number, column: number) => TV_KEY_ROWS[row]?.[column] ?? { kind: "go" as const, span: 1 };
    expect(tvTyped("mis", key(2, 4))).toBe("miso");
    expect(tvTyped("miso", key(4, 0))).toBe("miso.com");
    expect(tvTyped("miso", key(4, 1))).toBe("miso ");
    expect(tvTyped("miso ", key(4, 1))).toBe("miso ");
    expect(tvTyped("", key(4, 1))).toBe("");
    expect(tvTyped("miso", key(4, 2))).toBe("mis");
    expect(tvTyped("miso", key(4, 3))).toBeNull();
    expect(dropLast("")).toBe("");
  });
});

describe("Start", () => {
  test("the search row, the favorites one to a site, the open tabs newest first", () => {
    const state = stubState(false);
    const groups = tvStart(state);
    expect(groups.map((group) => group.id)).toEqual(["search", "favorites", "tabs"]);
    const favorites = tvFavorites(state);
    expect(favorites.length).toBeLessThanOrEqual(TV_START.columns * TV_START.favoriteRows);
    expect(favorites.slice(0, state.pins.length).map((tile) => tile.id)).toEqual(state.pins.map((pin) => `pin:${pin.id}`));
    const tabs = tvTabs(state);
    expect(tabs.every((tab) => hostOf(tab.url) !== null)).toBe(true);
    expect(tabs.map((tab) => tab.lastActive ?? 0)).toEqual([...tabs.map((tab) => tab.lastActive ?? 0)].sort((a, b) => b - a));
    expect(groups[2]?.rows.flat().length).toBeLessThanOrEqual(TV_START.tabColumns * TV_START.tabRows);
    const { rows } = startRows(groups);
    expect(rows[0]).toEqual([TV_START_WIDE]);
    expect(rows[1]?.length).toBe(Math.min(favorites.length, TV_START.columns));
    // Every row is as wide as the screen when it is full: a favorite a fifth of it, an open tab a quarter.
    expect(rows[1]?.[0]).toBe(TV_START_WIDE / TV_START.columns);
    expect(rows.at(-1)?.[0]).toBe(TV_START_WIDE / TV_START.tabColumns);
  });
  test("with Chrome and nothing open yet, Start is the search alone", () => {
    expect(tvStart(stubState(true)).map((group) => group.id)).toEqual(["search"]);
  });
  test("a bookmark of a site that is already a favorite is not a second tile", () => {
    const state = stubState(false);
    const pin = state.pins[0];
    if (!pin) throw new Error("the stub has favorites");
    const marked: BrowserState = { ...state, bookmarks: { bar: { id: "1", title: "Bar", added: 0, children: [{ id: "9", title: "Again", url: pin.url, added: 0 }] }, other: { id: "2", title: "Other", added: 0, children: [] }, mobile: { id: "3", title: "Mobile", added: 0, children: [] } } };
    expect(tvFavorites(marked).some((tile) => tile.id === "bookmark:9")).toBe(false);
  });
  test("the ring walks the tiles; Center on a tab shows it, on the search opens Typing", () => {
    const state = atStart();
    expect(tvScreen(state, TV_START_STATE)).toBe("start");
    const down = press(state, TV_START_STATE, move("down"));
    expect(down.tv.start).toEqual({ row: 1, column: 0 });
    const tile = startRows(tvStart(state)).tiles[1]?.[0];
    const opened = press(down.state, down.tv, CHOOSE);
    expect(tile?.actions.length).toBeGreaterThan(0);
    expect(tvScreen(opened.state, opened.tv)).toBe("page");
    const typing = press(state, TV_START_STATE, CHOOSE);
    expect(typing.state.command?.mode).toBe("go");
    expect(tvScreen(typing.state, typing.tv)).toBe("typing");
  });
  test("Back leaves Toasti running; a keyboard types into the search", () => {
    const state = atStart();
    expect(tvKey(state, TV_START_STATE, BACK, "dashi").leave).toBe(true);
    expect(tvKey(state, TV_START_STATE, { kind: "back", held: true }, "dashi").leave).toBeUndefined();
    const typed = press(state, TV_START_STATE, { kind: "text", text: "m" });
    expect(typed.state.command?.query).toBe("m");
  });
});

describe("Typing", () => {
  const typing = (): { state: BrowserState; tv: TvState } => press(atStart(), TV_START_STATE, CHOOSE);
  test("starts on the first letter; Center types the key under the ring", () => {
    let at = typing();
    expect(at.tv.keys).toEqual(TV_KEYS_START);
    at = press(at.state, at.tv, CHOOSE);
    expect(at.state.command?.query).toBe("a");
    at = press(at.state, at.tv, move("right"));
    at = press(at.state, at.tv, CHOOSE);
    expect(at.state.command?.query).toBe("ab");
    // Held, a letter is typed once.
    expect(press(at.state, at.tv, { kind: "choose", held: true }).state.command?.query).toBe("ab");
  });
  test("Back deletes a character, held clears, and on nothing closes; Delete repeats when held", () => {
    let at = typing();
    at = { state: reduce(at.state, { type: "query", text: "miso" }), tv: at.tv };
    expect(press(at.state, at.tv, BACK).state.command?.query).toBe("mis");
    expect(press(at.state, at.tv, { kind: "erase" }).state.command?.query).toBe("mis");
    const cleared = press(at.state, at.tv, { kind: "back", held: true });
    expect(cleared.state.command?.query).toBe("");
    expect(press(cleared.state, cleared.tv, { kind: "back", held: true }).state.command).not.toBeNull();
    const closed = press(cleared.state, cleared.tv, BACK);
    expect(closed.state.command).toBeNull();
    expect(tvScreen(closed.state, closed.tv)).toBe("start");
    const onDelete = { ...at.tv, keys: { row: 4, column: 2 } };
    expect(press(at.state, onDelete, { kind: "choose", held: true }).state.command?.query).toBe("mis");
  });
  test("Go goes there, and does nothing on nothing", () => {
    const at = typing();
    const onGo = { ...at.tv, keys: { row: 4, column: 3 } };
    expect(tvKey(at.state, onGo, CHOOSE, "dashi").actions).toEqual([]);
    const typed = reduce(at.state, { type: "query", text: "example.com" });
    expect(tvKey(typed, onGo, CHOOSE, "dashi").actions).toEqual([{ type: "go", text: "example.com", newTab: typed.command?.newTab ?? false }]);
    const gone = press(typed, onGo, CHOOSE);
    expect(gone.state.command).toBeNull();
  });
  test("the suggestions are the command bar's, without its actions, a row over the keys", () => {
    const typed = reduce(typing().state, { type: "query", text: "mi" });
    const suggestions = tvSuggestions(typed, "dashi");
    expect(suggestions.length).toBeGreaterThan(0);
    expect(suggestions.length).toBeLessThanOrEqual(3);
    expect(suggestions.every((item) => item.group !== "Actions")).toBe(true);
    // Up from the digits is a suggestion; down from it the digits again.
    const up = typingMove({ row: 0, column: 9 }, "up", suggestions.length);
    expect(up.row).toBe(-1);
    expect(up.column).toBe(suggestions.length - 1);
    expect(typingMove(up, "down", suggestions.length).row).toBe(0);
    expect(typingMove({ row: 0, column: 4 }, "up", 0)).toEqual({ row: 0, column: 4 });
    // The suggestions went while the ring was on them.
    expect(typingMove({ row: -1, column: 2 }, "down", 0)).toEqual({ row: 1, column: 0 });
    const under = typingAt({ row: -1, column: 0 }, suggestions);
    expect(under && "item" in under ? under.item : null).toBe(suggestions[0] ?? null);
    const chosen = tvKey(typed, { ...TV_START_STATE, keys: { row: -1, column: 0 } }, CHOOSE, "dashi");
    expect(chosen.actions).toEqual(suggestions[0] ? [suggestions[0].action] : []);
  });
  test("a keyboard's letters go into the query", () => {
    const at = typing();
    expect(press(at.state, at.tv, { kind: "text", text: "x" }).state.command?.query).toBe("x");
  });
});

describe("on a page", () => {
  test("a pointer works it; Toasti's own screens take the ring", () => {
    expect(tvScreen(stubState(false), TV_START_STATE)).toBe("page");
    expect((["start", "typing", "menu", "tabs", "page"] as const).map(touchUse)).toEqual(["steps", "steps", "steps", "steps", "pointer"]);
    expect(tvPassKeys("page")).toEqual(["escape", "f10"]);
    expect(tvPassKeys("menu")).toContain("enter");
  });
  test("Back is the page before, and Start when there is none", () => {
    const state = stubState(false);
    const tab = state.spaces.flatMap((space) => space.tabs).find((each) => each.id === state.spaces.find((space) => space.id === state.space)?.active);
    if (!tab) throw new Error("the stub shows a tab");
    const withBack = { ...state, spaces: state.spaces.map((space) => ({ ...space, tabs: space.tabs.map((each) => (each.id === tab.id ? { ...each, canGoBack: true } : each)) })) };
    expect(tvKey(withBack, TV_START_STATE, BACK, "dashi").actions).toEqual([{ type: "back" }]);
    const none = { ...state, spaces: state.spaces.map((space) => ({ ...space, tabs: space.tabs.map((each) => ({ ...each, canGoBack: false })) })) };
    const home = press(none, TV_START_STATE, BACK);
    expect(tvScreen(home.state, home.tv)).toBe("start");
    // Start is one tab: Back there from another page shows it again, it opens no second.
    const again = apply(home.state, [{ type: "activate", tab: tab.id }]);
    expect(showStart(again)).toEqual([{ type: "activate", tab: home.state.spaces.find((space) => space.id === home.state.space)?.active ?? "" }]);
  });
  test("the page's other keys are the page's, and what the desktop has up keeps its own", () => {
    const state = stubState(false);
    expect(tvKey(state, TV_START_STATE, move("down"), "dashi").handled).toBe(false);
    expect(tvKey(state, TV_START_STATE, CHOOSE, "dashi").handled).toBe(false);
    const find = reduce(state, { type: "openFind" });
    expect(desktopHolds(find)).toBe(true);
    expect(tvKey(find, TV_START_STATE, BACK, "dashi").handled).toBe(false);
    const moving = reduce(state, { type: "openCommand", newTab: false, mode: "move" });
    expect(tvScreen(moving, TV_START_STATE)).toBe("page");
    expect(tvKey(moving, TV_START_STATE, BACK, "dashi").handled).toBe(false);
  });
});

describe("the menu over a page", () => {
  const open = (): { state: BrowserState; tv: TvState } => press(stubState(false), TV_START_STATE, { kind: "menu" });
  test("its rows, quiet where there is nothing to do", () => {
    const state = stubState(false);
    expect(tvMenu(state).map((row) => row.id)).toEqual(["back", "forward", "reload", "start", "tabs", "bookmark", "zoomOut", "zoomIn", "close"]);
    const blank = atStart();
    const off = tvMenu(blank).filter((row) => row.off).map((row) => row.id);
    expect(off).toEqual(expect.arrayContaining(["back", "forward", "reload", "bookmark", "zoomOut", "zoomIn"]));
    expect(tvMenu(stubState(true)).find((row) => row.id === "close")?.off).toBe(true);
  });
  test("the ring walks it and stops at its ends; Back and the menu key put it away", () => {
    let at = open();
    expect(tvScreen(at.state, at.tv)).toBe("menu");
    expect(press(at.state, at.tv, move("left")).tv.menu).toBe(0);
    for (let step = 0; step < 20; step += 1) at = press(at.state, at.tv, move("right"));
    expect(at.tv.menu).toBe(tvMenu(at.state).length - 1);
    expect(press(at.state, at.tv, BACK).tv.over).toBeNull();
    expect(press(at.state, at.tv, { kind: "menu" }).tv.over).toBeNull();
  });
  test("zooming stays up, the rest put the menu away, a quiet row does nothing", () => {
    const at = open();
    const index = (id: string): number => tvMenu(at.state).findIndex((row) => row.id === id);
    const larger = tvKey(at.state, { ...at.tv, menu: index("zoomIn") }, CHOOSE, "dashi");
    expect(larger.tv.over).toBe("menu");
    expect(larger.actions).toEqual([{ type: "zoom", how: "in" }]);
    const reload = tvKey(at.state, { ...at.tv, menu: index("reload") }, CHOOSE, "dashi");
    expect([reload.tv.over, reload.actions]).toEqual([null, [{ type: "reload" }]]);
    const none = { ...at.state, spaces: at.state.spaces.map((space) => ({ ...space, tabs: space.tabs.map((each) => ({ ...each, canGoBack: false })) })) };
    const quiet = tvKey(none, { ...at.tv, menu: index("back") }, CHOOSE, "dashi");
    expect([quiet.tv.over, quiet.actions]).toEqual(["menu", []]);
    const start = press(at.state, { ...at.tv, menu: index("start") }, CHOOSE);
    expect(tvScreen(start.state, start.tv)).toBe("start");
  });
  test("bookmarking leaves no card of the desktop's up, and fills the button", () => {
    const at = open();
    const index = tvMenu(at.state).findIndex((row) => row.id === "bookmark");
    const row = tvMenu(at.state)[index];
    if (!row || row.off) throw new Error("the stub's page can be bookmarked");
    const marked = press(at.state, { ...at.tv, menu: index }, CHOOSE);
    expect(marked.state.overlay).toBeNull();
    expect(tvMenu(marked.state)[index]?.on).toBe(!row.on);
  });
  test("Tabs opens the cards: New tab first, Center shows one, Back is the menu again", () => {
    const at = open();
    const tabs = press(at.state, { ...at.tv, menu: tvMenu(at.state).findIndex((row) => row.id === "tabs") }, CHOOSE);
    expect(tvScreen(tabs.state, tabs.tv)).toBe("tabs");
    const cards = tvTabCards(tabs.state);
    expect(cards[0]?.id).toBe("new");
    expect(cards.length).toBe(tvTabs(tabs.state).length + 1);
    const down = press(tabs.state, tabs.tv, move("down"));
    expect(down.tv.tabs).toBe(Math.min(TV_TAB_COLUMNS, cards.length - 1));
    expect(press(tabs.state, tabs.tv, BACK).tv.over).toBe("menu");
    const second = press(tabs.state, { ...tabs.tv, tabs: 1 }, CHOOSE);
    expect(second.tv.over).toBeNull();
    expect(`tab:${second.state.spaces.find((space) => space.id === second.state.space)?.active}`).toBe(cards[1]?.id ?? "");
  });
});

describe("a page's size on a TV", () => {
  const profile = (): string => mkdtempSync(join(tmpdir(), "toasti-zoom-"));
  const levels = (dir: string): unknown => JSON.parse(readFileSync(preferencesFile(dir), "utf8")).partition.default_zoom_level;
  test("is Chrome's own default zoom, written before it starts", () => {
    expect(TV_ZOOMS).toContain(stubState(true).prefs.tvZoom);
    expect(zoomLevel(100)).toBe(0);
    expect(zoomLevel(120)).toBeCloseTo(1, 10);
    const dir = profile();
    prepareDefaultZoom(dir, 150);
    expect(levels(dir)).toEqual({ x: zoomLevel(150) });
    expect(existsSync(tvZoomMark(dir))).toBe(true);
  });
  test("keeps what else Chrome's preferences hold, a site's own size too", () => {
    const dir = profile();
    mkdirSync(join(dir, "Default"), { recursive: true });
    const sites = { x: { "miso.example": { zoom_level: 1 } } };
    writeFileSync(preferencesFile(dir), JSON.stringify({ browser: { has_seen_welcome_page: true }, partition: { per_host_zoom_levels: sites } }));
    prepareDefaultZoom(dir, 175);
    const prefs = JSON.parse(readFileSync(preferencesFile(dir), "utf8"));
    expect(prefs.browser).toEqual({ has_seen_welcome_page: true });
    expect(prefs.partition).toEqual({ per_host_zoom_levels: sites, default_zoom_level: { x: zoomLevel(175) } });
  });
  test("at 100 %, and off a TV after one, the default is Chrome's again", () => {
    const dir = profile();
    prepareDefaultZoom(dir, 150);
    prepareDefaultZoom(dir, 100);
    expect(levels(dir)).toEqual({});
    prepareDefaultZoom(dir, 150);
    prepareDefaultZoom(dir, null);
    expect(levels(dir)).toEqual({});
    expect(existsSync(tvZoomMark(dir))).toBe(false);
  });
  test("off a TV a profile no TV touched is left alone, and so is a file that can't be read", () => {
    const plain = profile();
    prepareDefaultZoom(plain, null);
    expect(existsSync(preferencesFile(plain))).toBe(false);
    const broken = profile();
    mkdirSync(join(broken, "Default"), { recursive: true });
    writeFileSync(preferencesFile(broken), "{ not json");
    prepareDefaultZoom(broken, 150);
    expect(readFileSync(preferencesFile(broken), "utf8")).toBe("{ not json");
  });
});

test("the shown page is given Chrome's own focus through DevTools, and nothing is asked without a page", () => {
  const sent: string[] = [];
  const tab = { id: "t1", targetId: "T1", title: "", url: "https://example.org/", agent: null, since: 0 };
  const browser = {
    list: () => [tab],
    send: async (to: { targetId: string }, method: string) => void sent.push(`${to.targetId} ${method}`),
  };
  expect(focusShownPage({ browser, shown: () => "T1" })).toBe(true);
  expect(sent).toEqual(["T1 Page.bringToFront"]);
  // One of the shell's own pages, a target Chrome has not named yet, another tab's, no Chrome.
  expect(focusShownPage({ browser, shown: () => null })).toBe(false);
  expect(focusShownPage({ browser, shown: () => undefined })).toBe(false);
  expect(focusShownPage({ browser, shown: () => "T2" })).toBe(false);
  expect(focusShownPage({ browser: null, shown: () => "T1" })).toBe(false);
  expect(focusShownPage({ browser, shown: undefined })).toBe(false);
  expect(sent).toHaveLength(1);
});
