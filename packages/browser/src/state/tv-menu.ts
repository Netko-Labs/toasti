/**
 * The menu over a page on a TV (`shell/tv/TvMenu.tsx`): what the desktop's sidebar and shortcuts
 * do, as one row of round buttons a ring steps along; and the tabs as cards (`TvTabs.tsx`).
 */
import type { IconName } from "../shell/icons.tsx";
import { internalPage } from "./internal.ts";
import { bookmarkable, bookmarksOfShown } from "./library.ts";
import { activeTab, currentSpace } from "./reduce.ts";
import { tabTile, tvTabs, type TvTile } from "./tv-start.ts";
import type { Action, BrowserState } from "./types.ts";

export interface TvMenuRow {
  id: "back" | "forward" | "reload" | "start" | "tabs" | "bookmark" | "zoomOut" | "zoomIn" | "close";
  label: string;
  icon: IconName;
  /** What it asks of the browser; `start` and `tabs` are screens of the TV's (`tv.ts`). */
  actions: Action[];
  /** Nothing to do now (no page to go back to): drawn quiet, and the ring's Center does nothing. */
  off?: boolean;
  /** It stays up after it runs: zooming is pressed more than once. */
  stays?: boolean;
  /** Shown filled: this page is bookmarked. */
  on?: boolean;
}

/** What to ask so that Start shows: its tab again if this Space has one, else a new one, with no typing over it. */
export function showStart(state: BrowserState): Action[] {
  const open = currentSpace(state).tabs.find((tab) => internalPage(tab.url) === "newtab");
  return open ? [{ type: "activate", tab: open.id }] : [{ type: "newTab" }, { type: "closeCommand" }];
}

/** The menu's buttons for the page shown, left to right. */
export function tvMenu(state: BrowserState): TvMenuRow[] {
  const tab = activeTab(state);
  const web = tab !== null && internalPage(tab.url) === null;
  const marked = bookmarksOfShown(state, tab).length > 0;
  const canMark = bookmarkable(tab) && state.bookmarks !== undefined;
  // The desktop's card that says where it went has no place here: the button fills instead.
  const bookmark: Action[] = marked ? [{ type: "bookmarkPage", remove: true }] : [{ type: "bookmarkPage" }, { type: "closeOverlay" }];
  return [
    { id: "back", label: "Back", icon: "back", actions: [{ type: "back" }], off: !tab?.canGoBack },
    { id: "forward", label: "Forward", icon: "forward", actions: [{ type: "forward" }], off: !tab?.canGoForward },
    { id: "reload", label: "Reload", icon: "reload", actions: [{ type: "reload" }], off: !web },
    { id: "start", label: "Start", icon: "home", actions: showStart(state) },
    { id: "tabs", label: "Tabs", icon: "tabs", actions: [] },
    { id: "bookmark", label: marked ? "Bookmarked" : "Bookmark", icon: "bookmark", actions: bookmark, off: !canMark, on: marked },
    { id: "zoomOut", label: "Smaller", icon: "minus", actions: [{ type: "zoom", how: "out" }], off: !web, stays: true },
    { id: "zoomIn", label: "Larger", icon: "plus", actions: [{ type: "zoom", how: "in" }], off: !web, stays: true },
    { id: "close", label: "Close tab", icon: "close", actions: tab ? [{ type: "close", tab: tab.id }] : [], off: tab === null },
  ];
}

/** Tab cards across in the switcher. */
export const TV_TAB_COLUMNS = 4;

/** The switcher's cards: a new tab first, then every tab, seen last first. */
export function tvTabCards(state: BrowserState): TvTile[] {
  const fresh: TvTile = { id: "new", name: "New tab", actions: showStart(state) };
  return [fresh, ...tvTabs(state).map(tabTile)];
}
