/**
 * What Start shows on a TV (`shell/tv/TvStart.tsx`), in place of the new tab page: the row that
 * opens typing, the person's Favorites and bookmarks bar as large tiles, then the tabs that are
 * open, the one seen last first. All of it is the shell's state: nothing is fetched or placed.
 */
import { internalPage } from "./internal.ts";
import type { RingRows } from "./tv-ring.ts";
import type { Action, BrowserState, Tab } from "./types.ts";

/** Favorites across and their rows; open tabs across (fewer: a page's name is longer than a site's) and their rows. */
export const TV_START = { columns: 5, favoriteRows: 2, tabColumns: 4, tabRows: 1 } as const;

export interface TvTile {
  id: string;
  /** Under its mark: a site's or a page's name, short. */
  name: string;
  /** Second line, quieter: the page's site. */
  detail?: string;
  favicon?: string;
  actions: Action[];
}

export interface TvStartGroup {
  id: "search" | "favorites" | "tabs";
  /** Said over its tiles; the search row has none. */
  title?: string;
  /** Its tiles, a row at a time. */
  rows: TvTile[][];
}

export function hostOf(url: string): string | null {
  try {
    const host = new URL(url).host;
    return host === "" ? null : host.replace(/^www\./, "");
  } catch {
    return null;
  }
}

/** A site's short name from its host: its first label, capitalised. */
function siteName(host: string): string {
  const first = host.split(".")[0] ?? host;
  return first.charAt(0).toUpperCase() + first.slice(1);
}

const chunk = <T>(items: readonly T[], size: number): T[][] =>
  Array.from({ length: Math.ceil(items.length / size) }, (_, index) => items.slice(index * size, (index + 1) * size));

/** Every web tab of the person's Spaces (agents' and Toasti's own pages left out), seen last first. */
export function tvTabs(state: BrowserState): Tab[] {
  return state.spaces
    .filter((space) => !space.agent)
    .flatMap((space) => space.tabs)
    .filter((tab) => internalPage(tab.url) === null && hostOf(tab.url) !== null)
    .sort((a, b) => (b.lastActive ?? 0) - (a.lastActive ?? 0));
}

/** The favicon a site is known by: an open tab's or a Favorite's of the same host. */
function faviconFor(state: BrowserState, host: string): string | undefined {
  const known = [...state.pins, ...state.spaces.flatMap((space) => space.tabs)].find((each) => each.favicon && hostOf(each.url) === host);
  return known?.favicon;
}

/** The Favorites, then the bookmarks bar's pages, one tile a site. */
export function tvFavorites(state: BrowserState): TvTile[] {
  const tiles: TvTile[] = [];
  const hosts = new Set<string>();
  for (const pin of state.pins) {
    const host = hostOf(pin.url);
    if (host === null || hosts.has(host)) continue;
    hosts.add(host);
    tiles.push({ id: `pin:${pin.id}`, name: pin.title, ...(pin.favicon ? { favicon: pin.favicon } : {}), actions: [{ type: "openPin", pin: pin.id }] });
  }
  for (const bookmark of state.bookmarks?.bar.children ?? []) {
    const host = bookmark.url ? hostOf(bookmark.url) : null;
    if (!bookmark.url || host === null || hosts.has(host)) continue;
    hosts.add(host);
    const favicon = faviconFor(state, host);
    tiles.push({
      id: `bookmark:${bookmark.id}`,
      name: bookmark.title || siteName(host),
      ...(favicon ? { favicon } : {}),
      actions: [{ type: "go", text: bookmark.url, newTab: false }],
    });
  }
  return tiles.slice(0, TV_START.columns * TV_START.favoriteRows);
}

/** A tab as a tile: its title over its site. */
export function tabTile(tab: Tab): TvTile {
  const host = hostOf(tab.url);
  return {
    id: `tab:${tab.id}`,
    name: tab.name ?? tab.title,
    ...(host ? { detail: host } : {}),
    ...(tab.favicon ? { favicon: tab.favicon } : {}),
    actions: [{ type: "activate", tab: tab.id }],
  };
}

/** Start's groups, top to bottom; a group with nothing in it is left out. */
export function tvStart(state: BrowserState): TvStartGroup[] {
  const search: TvTile = { id: "search", name: "Search or type an address", actions: [{ type: "openCommand", newTab: false }] };
  const favorites = tvFavorites(state);
  const tabs = tvTabs(state)
    .slice(0, TV_START.tabColumns * TV_START.tabRows)
    .map(tabTile);
  const groups: TvStartGroup[] = [{ id: "search", rows: [[search]] }];
  if (favorites.length > 0) groups.push({ id: "favorites", title: "Favorites", rows: chunk(favorites, TV_START.columns) });
  if (tabs.length > 0) groups.push({ id: "tabs", title: "Open tabs", rows: chunk(tabs, TV_START.tabColumns) });
  return groups;
}

/** How wide Start is in the ring's unit: one that both a favorite's fifth and a tab's quarter are whole in. */
export const TV_START_WIDE = TV_START.columns * TV_START.tabColumns;

/** A tile's width in that unit, by its group: the search row is the whole width. */
const spanOf = (group: TvStartGroup): number => (group.id === "search" ? TV_START_WIDE : group.id === "favorites" ? TV_START.tabColumns : TV_START.columns);

/** Start's tiles as the ring's rows, each tile as wide as it is drawn, so the ring goes to what lies under it. */
export function startRows(groups: readonly TvStartGroup[]): { rows: RingRows; tiles: TvTile[][] } {
  const tiles = groups.flatMap((group) => group.rows);
  return { tiles, rows: groups.flatMap((group) => group.rows.map((row) => row.map(() => spanOf(group)))) };
}
