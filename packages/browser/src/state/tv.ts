/**
 * Toasti on a TV (docs/decisions.md, "Toasti on a TV"): which screen shows, where the ring is on
 * each, and what the remote's keys do there. The browser's own state stays the browser's
 * (`types.ts`): this holds only what a TV adds, and answers a key with the actions to dispatch.
 *
 * Toasti's own screens are worked with a ring: Start (in place of the new tab page), Typing (the
 * command bar's query, typed on a grid of keys), the menu over a page, and the tabs. A web page is
 * worked with a pointer, as the web expects (`touchUse`): there Back is the only key the shell
 * takes. Pure.
 */
import type { Platform } from "../platform.ts";
import { type CommandItem, commandItems } from "./commands.ts";
import { internalPage } from "./internal.ts";
import { panesOf } from "./panes.ts";
import { activeTab, blankTab, currentSpace } from "./reduce.ts";
import { dropLast, TV_KEY_COLUMNS, TV_KEY_ROWS, TV_KEY_SPANS, type TvKeyCap, tvTyped } from "./tv-keys.ts";
import { showStart, TV_TAB_COLUMNS, tvMenu, tvTabCards } from "./tv-menu.ts";
import { type Direction, plainRow, type RingAt, ringIn, ringMove, type RingRows } from "./tv-ring.ts";
import { startRows, tvStart } from "./tv-start.ts";
import type { Action, BrowserState } from "./types.ts";

export type TvScreen = "start" | "typing" | "menu" | "tabs" | "page";

/** What the remote's touch surface is for on a screen: a ring's steps, or a pointer (a web page). */
export type TouchUse = "steps" | "pointer";

/** A key as the TV's screens read it. `held`: it repeats because it is kept down. */
export type TvPress =
  | { kind: "move"; direction: Direction }
  | { kind: "choose"; held: boolean }
  | { kind: "back"; held: boolean }
  | { kind: "erase" }
  | { kind: "text"; text: string }
  /** A keyboard's own way to the menu (F10, the Menu key). */
  | { kind: "menu" }
  | { kind: "other" };

/** A key as the window hears it (mirin's `WindowKeyInfo`, by shape). */
export interface TvKeyInfo {
  key: string;
  text?: string;
  pasted?: string;
  ctrl: boolean;
  alt: boolean;
  meta: boolean;
  repeat: boolean;
}

const MOVES: Readonly<Record<string, Direction>> = { up: "up", down: "down", left: "left", right: "right" };

/**
 * The remote's keys as they arrive (Dashi's remote is a keyboard): the arrows move, Enter is
 * Center, Escape is Back, and a key kept down repeats (`held`). A chord is never the TV's: a
 * keyboard's shortcuts stay the desktop's.
 */
export function tvPressOf(key: TvKeyInfo): TvPress {
  if (key.ctrl || key.alt || key.meta) return { kind: "other" };
  const direction = MOVES[key.key];
  if (direction) return { kind: "move", direction };
  if (key.key === "enter") return { kind: "choose", held: key.repeat };
  if (key.key === "escape") return { kind: "back", held: key.repeat };
  if (key.key === "backspace") return { kind: "erase" };
  if (key.key === "f10" || key.key === "menu") return { kind: "menu" };
  const typed = key.pasted ?? key.text ?? "";
  return typed !== "" && !/[\u0000-\u001f\u007f]/.test(typed) ? { kind: "text", text: typed } : { kind: "other" };
}

export interface TvState {
  /** What is up over the page: the menu, or the tabs opened from it. */
  over: "menu" | "tabs" | null;
  /** The ring on Start, among the keys (row -1 is the suggestions), on the menu and among the tabs. */
  start: RingAt;
  keys: RingAt;
  menu: number;
  tabs: number;
}

/** Typing starts on the first letter: the digits are a row up, the suggestions two. */
export const TV_KEYS_START: RingAt = { row: 1, column: 0 };
export const TV_START_STATE: TvState = { over: null, start: { row: 0, column: 0 }, keys: TV_KEYS_START, menu: 0, tabs: 0 };

/** How many of the command bar's rows show over the keys. */
export const TV_SUGGESTIONS = 3;
const SUGGESTED: ReadonlySet<CommandItem["group"]> = new Set(["Go", "Tabs", "History", "Cleaned up"]);

/** The desktop's own layers are up (first run, a sheet, a menu, Find, a Glance, a list of the command bar's): a pointer answers them, and their keys are theirs. */
export function desktopHolds(state: BrowserState): boolean {
  if (state.welcome || state.askEngine !== null || state.overlay !== null || state.customize) return true;
  if (state.find !== null || state.drag !== null || (state.command !== null && state.command.mode !== "go")) return true;
  return panesOf(currentSpace(state)).glance !== null;
}

/** Which screen shows. What the desktop draws over the window counts as a page: a pointer answers it. */
export function tvScreen(state: BrowserState, tv: TvState): TvScreen {
  if (desktopHolds(state)) return "page";
  if (state.command) return "typing";
  if (tv.over) return tv.over;
  return activeTab(state) === null || blankTab(state) !== null ? "start" : "page";
}

export const touchUse = (screen: TvScreen): TouchUse => (screen === "page" ? "pointer" : "steps");

/** The command bar's rows a TV offers while typing: where the text goes, tabs and history; never its actions. */
export function tvSuggestions(state: BrowserState, platform: Platform, now?: number): CommandItem[] {
  return commandItems(state, platform, now)
    .filter((item) => SUGGESTED.has(item.group))
    .slice(0, TV_SUGGESTIONS);
}

/** The keys' rows for the ring, the suggestions (when there are any) as a row over them. */
function typingRows(suggestions: number): RingRows {
  const over = suggestions > 0 ? Array.from({ length: suggestions }, () => TV_KEY_COLUMNS / suggestions) : [];
  return [over, ...TV_KEY_SPANS];
}

/** One step among the keys and the suggestions; `keys.row` -1 is the suggestions. */
export function typingMove(at: RingAt, direction: Direction, suggestions: number): RingAt {
  const rows = typingRows(suggestions);
  const from = ringIn(rows, { row: at.row + 1, column: at.column });
  // The suggestions went while the ring was on them: it is on the keys' first row.
  const here = suggestions === 0 && from.row === 0 ? { row: 1, column: 0 } : from;
  const next = ringMove(rows, here, direction);
  return { row: next.row - 1, column: next.column };
}

/** The key under the ring, or the suggestion (`keys.row` -1). */
export function typingAt(at: RingAt, suggestions: readonly CommandItem[]): { key: TvKeyCap } | { item: CommandItem } | null {
  if (at.row < 0) {
    const item = suggestions[Math.min(at.column, suggestions.length - 1)];
    return item ? { item } : null;
  }
  const key = TV_KEY_ROWS[at.row]?.[at.column];
  return key ? { key } : null;
}

export interface TvStep {
  tv: TvState;
  actions: Action[];
  /** Out of Toasti, which keeps running: Back from Start (the TV's home takes over). */
  leave?: true;
  /** The key was this screen's; false leaves it to the desktop's shortcuts. */
  handled: boolean;
}

const done = (tv: TvState, actions: Action[] = []): TvStep => ({ tv, actions, handled: true });

function startKey(state: BrowserState, tv: TvState, press: TvPress): TvStep {
  const { rows, tiles } = startRows(tvStart(state));
  const at = ringIn(rows, tv.start);
  if (press.kind === "move") return done({ ...tv, start: ringMove(rows, at, press.direction) });
  if (press.kind === "choose") return press.held ? done(tv) : done({ ...tv, start: at, keys: TV_KEYS_START }, tiles[at.row]?.[at.column]?.actions ?? []);
  if (press.kind === "back") return press.held ? done(tv) : { ...done(tv), leave: true };
  // A keyboard types straight into the search, as on the desktop's new tab page.
  if (press.kind === "text" && press.text.trim() !== "") return done({ ...tv, keys: TV_KEYS_START }, [{ type: "openCommand", newTab: false, query: press.text }]);
  if (press.kind === "menu") return done({ ...tv, over: "menu", menu: 0 });
  return { tv, actions: [], handled: false };
}

function typingKey(state: BrowserState, tv: TvState, press: TvPress, platform: Platform): TvStep {
  const command = state.command;
  if (!command) return done(tv);
  const query = command.query;
  const suggestions = tvSuggestions(state, platform);
  const go: Action[] = query.trim() === "" ? [] : [{ type: "go", text: query, newTab: command.newTab }];
  if (press.kind === "move") return done({ ...tv, keys: typingMove(tv.keys, press.direction, suggestions.length) });
  if (press.kind === "text") return done(tv, [{ type: "query", text: query + press.text }]);
  if (press.kind === "erase") return done(tv, [{ type: "query", text: dropLast(query) }]);
  if (press.kind === "back") {
    if (query === "") return press.held ? done(tv) : done(tv, [{ type: "closeCommand" }]);
    return done(tv, [{ type: "query", text: press.held ? "" : dropLast(query) }]);
  }
  if (press.kind !== "choose") return done(tv);
  const under = typingAt(tv.keys, suggestions);
  if (!under) return done(tv);
  if ("item" in under) return press.held ? done(tv) : done(tv, [under.item.action]);
  // Held, only Delete repeats: a letter kept down is typed once.
  if (press.held && under.key.kind !== "delete") return done(tv);
  const typed = tvTyped(query, under.key);
  return typed === null ? done(tv, go) : done(tv, [{ type: "query", text: typed }]);
}

function menuKey(state: BrowserState, tv: TvState, press: TvPress): TvStep {
  const rows = tvMenu(state);
  const at = Math.max(0, Math.min(tv.menu, rows.length - 1));
  if (press.kind === "move") return done({ ...tv, menu: ringMove([plainRow(rows.length)], { row: 0, column: at }, press.direction).column });
  if (press.kind === "back" || press.kind === "menu") return press.kind === "back" && press.held ? done(tv) : done({ ...tv, over: null });
  if (press.kind !== "choose" || press.held) return done(tv);
  const row = rows[at];
  if (!row || row.off) return done(tv);
  if (row.id === "tabs") return done({ ...tv, over: "tabs", tabs: 0 });
  return done({ ...tv, over: row.stays ? "menu" : null, menu: at }, row.actions);
}

function tabsKey(state: BrowserState, tv: TvState, press: TvPress): TvStep {
  const cards = tvTabCards(state);
  const rows = Array.from({ length: Math.ceil(cards.length / TV_TAB_COLUMNS) }, (_, row) => plainRow(Math.min(TV_TAB_COLUMNS, cards.length - row * TV_TAB_COLUMNS)));
  const at = ringIn(rows, { row: Math.floor(tv.tabs / TV_TAB_COLUMNS), column: tv.tabs % TV_TAB_COLUMNS });
  const index = at.row * TV_TAB_COLUMNS + at.column;
  if (press.kind === "move") {
    const next = ringMove(rows, at, press.direction);
    return done({ ...tv, tabs: next.row * TV_TAB_COLUMNS + next.column });
  }
  // Back goes up to the menu the tabs were opened from.
  if (press.kind === "back") return press.held ? done(tv) : done({ ...tv, over: "menu" });
  if (press.kind !== "choose" || press.held) return done(tv);
  return done({ ...tv, over: null, tabs: 0 }, cards[index]?.actions ?? []);
}

/** On a page the keys are the page's: the shell hears Back (it takes Escape from the page) and a keyboard's menu key. */
function pageKey(state: BrowserState, tv: TvState, press: TvPress): TvStep {
  if (desktopHolds(state)) return { tv, actions: [], handled: false };
  if (press.kind === "menu") return done({ ...tv, over: "menu", menu: 0 });
  if (press.kind !== "back") return { tv, actions: [], handled: false };
  if (press.held) return done(tv);
  const tab = activeTab(state);
  // One of Toasti's own pages (Settings, History) has no history: Back is Start.
  if (tab?.canGoBack && internalPage(tab.url) === null) return done(tv, [{ type: "back" }]);
  return done(tv, showStart(state));
}

/** What a key does on the screen that shows. */
export function tvKey(state: BrowserState, tv: TvState, press: TvPress, platform: Platform): TvStep {
  const screen = tvScreen(state, tv);
  if (screen === "start") return startKey(state, tv, press);
  if (screen === "typing") return typingKey(state, tv, press, platform);
  if (screen === "menu") return menuKey(state, tv, press);
  if (screen === "tabs") return tabsKey(state, tv, press);
  return pageKey(state, tv, press);
}

/** The keys the shell takes from a page that has the keyboard (mirin's `passKeys`), by the screen over it. */
export function tvPassKeys(screen: TvScreen): string[] {
  if (screen === "page") return ["escape", "f10"];
  return ["escape", "f10", "up", "down", "left", "right", "enter", "backspace"];
}
