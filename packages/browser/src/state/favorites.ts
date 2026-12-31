/**
 * Favorites (`state.pins`) are shared by every Space, and in each a Favorite has one tab of its own
 * (`Tab.favorite`). The tab stays the Favorite's wherever it goes, as a pinned tab does. Pure, like
 * `reduce.ts`, which calls these.
 */
import type { BrowserState, Pin, Space, Tab } from "./types.ts";

/** The Favorite's own tab in this Space, whatever page it is on. */
export function favoriteTab(space: Space, pin: Pin): Tab | undefined {
  return space.tabs.find((tab) => tab.favorite === pin.id);
}

/** What a press on the tile shows: its own tab, or a plain one already on its page, which becomes its own. */
export function favoriteTarget(space: Space, pin: Pin): Tab | undefined {
  return favoriteTab(space, pin) ?? space.tabs.find((tab) => tab.favorite === undefined && samePage(tab.url, pin.url));
}

/** The Favorite whose own tab this is. */
export function favoriteOf(tab: Tab, pins: readonly Pin[]): Pin | undefined {
  return tab.favorite === undefined ? undefined : pins.find((pin) => pin.id === tab.favorite);
}

/** A Favorite replaces its tab's row, without changing session order or folder membership. */
export function sidebarTabs(space: Space, pins: readonly Pin[]): Tab[] {
  return space.tabs.filter((tab) => !favoriteOf(tab, pins));
}

/** The tab the tile's speaker mutes: the Favorite's own, in this Space first, while it plays or is muted. */
export function favoritePlaying(state: BrowserState, pin: Pin): Tab | undefined {
  const own = state.spaces.flatMap((space) => {
    const tab = favoriteTab(space, pin);
    return tab && (tab.audible || tab.muted) ? [{ tab, isHere: space.id === state.space }] : [];
  });
  return (own.find(({ isHere }) => isHere) ?? own[0])?.tab;
}

/** Makes `tab` the Favorite's own in its Space, unless the Favorite has one there. */
export function bindFavorite(state: BrowserState, tab: string, pin: Pin): BrowserState {
  return {
    ...state,
    spaces: state.spaces.map((space) =>
      space.tabs.some((each) => each.id === tab) && !favoriteTab(space, pin)
        ? { ...space, tabs: space.tabs.map((each) => (each.id === tab ? { ...each, favorite: pin.id } : each)) }
        : space,
    ),
  };
}

export function unfavorite(state: BrowserState, pin: string): BrowserState {
  return {
    ...state,
    pins: state.pins.filter((each) => each.id !== pin),
    spaces: state.spaces.map((space) => ({ ...space, tabs: space.tabs.map((tab) => (tab.favorite === pin ? withoutFavorite(tab) : tab)) })),
  };
}

export function withoutFavorite(tab: Tab): Tab {
  const { favorite: _, ...plain } = tab;
  return plain;
}

/** Gives each Favorite without a tab here the first plain one on its page (sessions from before 0.6.2 don't say). */
export function adoptFavorites(space: Space, pins: readonly Pin[]): Space {
  return pins.reduce((next, pin) => {
    const target = favoriteTarget(next, pin);
    if (!target || target.favorite !== undefined) return next;
    return { ...next, tabs: next.tabs.map((tab) => (tab === target ? { ...tab, favorite: pin.id } : tab)) };
  }, space);
}

/** The page a tab goes back to: its Favorite's, or the one it was pinned on. */
export function homeOf(tab: Tab, pins: readonly Pin[]): string | undefined {
  return favoriteOf(tab, pins)?.url ?? (tab.pinned ? tab.home : undefined);
}

/** A Favorite's or pinned tab now on another page than its own. */
export function awayFromHome(tab: Tab, pins: readonly Pin[]): boolean {
  const home = homeOf(tab, pins);
  return home !== undefined && !samePage(home, tab.url);
}

/** "Use this page instead": the page the tab shows becomes its Favorite's, or the one it is pinned on. */
export function pinHere(state: BrowserState, id: string): BrowserState {
  const tab = state.spaces.flatMap((space) => space.tabs).find((each) => each.id === id);
  if (!tab || !awayFromHome(tab, state.pins)) return state;
  const favorite = favoriteOf(tab, state.pins);
  if (favorite) {
    const { favicon: _, ...plain } = favorite;
    const here: Pin = { ...plain, title: tab.title, url: tab.url, ...(tab.favicon ? { favicon: tab.favicon } : {}) };
    return { ...state, pins: state.pins.map((pin) => (pin === favorite ? here : pin)) };
  }
  return {
    ...state,
    spaces: state.spaces.map((space) => ({ ...space, tabs: space.tabs.map((each) => (each === tab ? { ...tab, home: tab.url } : each)) })),
  };
}

/** Chromium writes `https://a.example` as `https://a.example/`. */
function samePage(a: string, b: string): boolean {
  if (a === b) return true;
  const [left, right] = [URL.parse(a), URL.parse(b)];
  return left !== null && left.href === right?.href;
}
