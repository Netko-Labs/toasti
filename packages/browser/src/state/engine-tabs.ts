/**
 * Chrome's tabs into the shell's Spaces. Chrome knows tabs and windows;
 * Spaces are the shell's own, so a tab stays in the Space it first appeared
 * in (the current one), in Chrome's order. Chrome's active tab is the one
 * the page area shows, so its Space becomes the current one.
 */
import type { EngineTab } from "../bridge/protocol.ts";
import { showAddress } from "./address.ts";
import { internalTitle, internalUrl, isEngineNewTab } from "./internal.ts";
import { adoptFavorites, bindFavorite } from "./favorites.ts";
import { normalize } from "./spaces.ts";
import type { BrowserState, Place, Space, Tab } from "./types.ts";

/** The shell's id for Chrome's tab. */
export const tabId = (engineId: number): string => `e${engineId}`;

/** Chrome's id for the shell's tab; null for one Chrome doesn't own. */
export function engineId(id: string): number | null {
  if (!id.startsWith("e")) return null;
  const value = Number(id.slice(1));
  return Number.isInteger(value) ? value : null;
}

export function fromEngine(tab: EngineTab): Tab {
  // Chrome's new tab page is shown as Toasti's (Metal draws it; Chrome's WebUI never shows).
  if (isEngineNewTab(tab.url)) {
    return {
      id: tabId(tab.id),
      title: internalTitle("newtab"),
      url: internalUrl("newtab"),
      loading: false,
      progress: 1,
      crashed: tab.crashed,
      canGoBack: tab.back,
      canGoForward: tab.forward,
    };
  }
  const host = showAddress(tab.url).host;
  const title = tab.title || host || "New tab";
  return {
    id: tabId(tab.id),
    title,
    url: tab.url,
    ...(tab.favicon ? { favicon: tab.favicon } : {}),
    loading: tab.loading,
    progress: tab.progress,
    crashed: tab.crashed,
    ...(tab.audible ? { audible: true } : {}),
    ...(tab.muted ? { muted: true } : {}),
    ...(tab.zoom !== undefined && tab.zoom !== 100 ? { zoom: tab.zoom } : {}),
    ...(tab.security ? { security: tab.security } : {}),
    ...(tab.sleep ? { sleep: tab.sleep } : {}),
    ...(tab.pane ? { pane: tab.pane } : {}),
    ...(tab.inspects !== undefined ? { inspects: tabId(tab.inspects) } : {}),
    canGoBack: tab.back,
    canGoForward: tab.forward,
  };
}

/**
 * What the shell asks of Chrome at start (`BrowserState.engineStart`): show this tab of the shown
 * Space, or, when that Space has none of Chrome's tabs, a new tab (Chrome's new tab page, which the
 * shell shows as Toasti's).
 */
export const START_NEW_TAB = "newtab";

/**
 * Chrome's tabs into the Spaces: a tab the shell knows keeps its Space, its
 * place, its pin and folder; one Chrome restored goes back where the last
 * run had it (`homes`, from `state/session.ts`: its Space, pin, folder and
 * when it was last seen); any other joins the Space being shown at the end
 * of Today (after a restore, the restored shown tab's). Chrome's active tab
 * is the one the page area shows, so its Space becomes the current one.
 *
 * At `start` (the first tabs a Chrome reports, restored from its session) it is the other way
 * round: the shell stays in the Space it saved, each Space shows its most recently seen tab, and
 * Chrome is asked to show the shown Space's (`engineStart`), or a new tab when it has none; until
 * Chrome does, the person stays where they are. Otherwise Chrome would show, and play, a tab of a
 * Space nobody is looking at.
 */
export function applyEngineTabs(
  state: BrowserState,
  tabs: EngineTab[],
  homes: Record<string, string | Place> = {},
  at?: number,
  start = false,
): BrowserState {
  const known = new Map<string, { space: string; tab: Tab }>();
  for (const space of state.spaces) for (const tab of space.tabs) known.set(tab.id, { space: space.id, tab });
  const exists = (space: string): boolean => state.spaces.some((s) => s.id === space);
  const placeOf = (id: string): Place | undefined => {
    const home = homes[id];
    const place = typeof home === "string" ? { space: home } : home;
    return place && exists(place.space) ? place : undefined;
  };
  const shown = tabs.find((tab) => tab.active);
  const shownId = shown ? tabId(shown.id) : null;
  // The shell shows the tab Chrome shows, except one of its own pages (new tab, Settings): that
  // stays shown until Chrome shows another tab than before (`engineShown`).
  const here = state.spaces.find((space) => space.id === state.space);
  // An empty Space too: Chrome still shows another Space's tab under it, and its every change
  // (a title, a speaker) mustn't take the person back there.
  const ownShown = here?.active == null || engineId(here.active) === null;
  // While Chrome still shows an agent's tab the shell moved out of the person's Space (`engineWant`),
  // the person stays where they are.
  const want = state.engineWant ?? null;
  const shownSpace = shownId !== null ? known.get(shownId)?.space : undefined;
  // (If the person's tab closed meanwhile, there is nothing to wait for.)
  const holding =
    want !== null &&
    tabs.some((tab) => tabId(tab.id) === want) &&
    shownId !== null &&
    shownId !== want &&
    shownSpace !== state.space &&
    state.spaces.some((s) => s.id === shownSpace && s.agent);
  // At start, the shell asked Chrome to show the shown Space's tab (`engineStart`): until it does,
  // or the person shows another, the shell stays.
  const asked = state.engineStart ?? null;
  const startHolding =
    !start &&
    asked !== null &&
    shownId !== null &&
    (asked === START_NEW_TAB
      ? shownId === state.engineShown
      : shownId !== asked && tabs.some((tab) => tabId(tab.id) === asked) && shownSpace !== state.space);
  const moved =
    !holding && !startHolding && !(start && exists(state.space)) && shownId !== null && (!ownShown || shownId !== state.engineShown);
  // A copy of a tab (`duplicateTab`) goes beside its original, in its folder; so do its developer tools.
  const { beside, duplicating } = copiesOf(state.duplicating ?? [], tabs, known);
  for (const { id, inspects } of tabs) if (inspects !== undefined) beside.set(tabId(id), tabId(inspects));
  const current = moved
    ? (known.get(shownId)?.space ?? placeOf(shownId)?.space ?? known.get(beside.get(shownId) ?? "")?.space ?? state.space)
    : state.space;
  const placed = new Map<string, { space: string; tab: Tab }>();
  const icons = new Map<string, string>();
  for (const engineTab of tabs) {
    const fresh = fromEngine(engineTab);
    if (state.pins.length && fresh.favicon && (engineTab.active || !icons.has(fresh.url))) {
      icons.set(fresh.url, fresh.favicon);
    }
    const was = known.get(fresh.id);
    if (was) {
      const { pinned, name, home, folder } = was.tab;
      // Closed as Chrome's last tab, it stays as a new tab page: no longer the Favorite's.
      const isEmptied = fresh.url === internalUrl("newtab") && was.tab.url !== fresh.url;
      const favorite = isEmptied ? undefined : was.tab.favorite;
      // A tab that just stopped playing counts as seen then: cleaning up waits from there.
      const lastActive = was.tab.audible && !fresh.audible && at !== undefined ? at : was.tab.lastActive;
      placed.set(fresh.id, { space: was.space, tab: { ...fresh, pinned, name, home, favorite, folder, lastActive } });
      continue;
    }
    const original = known.get(beside.get(fresh.id) ?? "");
    if (original) {
      placed.set(fresh.id, { space: original.space, tab: { ...fresh, ...(original.tab.folder ? { folder: original.tab.folder } : {}), ...(at !== undefined ? { lastActive: at } : {}) } });
      continue;
    }
    const place = placeOf(fresh.id);
    const tab: Tab = {
      ...fresh,
      ...(place?.pinned ? { pinned: true } : {}),
      ...(place?.pinned && place.name ? { name: place.name } : {}),
      ...(place?.pinned ? { home: place.home || fresh.url } : {}),
      ...(place?.favorite ? { favorite: place.favorite } : {}),
      ...(place?.folder ? { folder: place.folder } : {}),
      ...(place?.seen !== undefined ? { lastActive: place.seen } : at !== undefined ? { lastActive: at } : {}),
    };
    placed.set(fresh.id, { space: place?.space ?? current, tab });
  }
  const spaces: Space[] = state.spaces.map((space) => {
    // Known tabs keep the shell's order; new ones follow in Chrome's.
    // The shell's own pages (`state/internal.ts`) aren't Chrome's: they stay where they are.
    const kept = space.tabs
      .filter((tab) => placed.get(tab.id)?.space === space.id || engineId(tab.id) === null)
      .map((tab) => placed.get(tab.id)?.tab ?? tab);
    const added = [...placed.values()].filter((p) => p.space === space.id && !known.has(p.tab.id)).map((p) => p.tab);
    const mine = [...kept];
    for (const tab of added) {
      const at = mine.findIndex((t) => t.id === beside.get(tab.id));
      if (at >= 0) mine.splice(at + 1, 0, tab);
      else mine.push(tab);
    }
    let active = space.active;
    if (moved && space.id === current) active = shownId;
    // At start: Chrome's shown tab where it is in the shown Space, else each Space's most recently seen.
    if (start && !mine.some((tab) => tab.id === active)) {
      active = space.id === current && mine.some((tab) => tab.id === shownId) ? shownId : lastSeen(mine);
    }
    if (!mine.some((tab) => tab.id === active)) active = mine[0]?.id ?? null;
    const merged = normalize({ ...space, tabs: mine.map((tab) => clean(tab)), active });
    return start ? adoptFavorites(merged, state.pins) : merged;
  });
  // A Favorite may have been saved before Chromium finished fetching
  // the icon. Keep its latest exact-match image even when the tab closes.
  let pins = state.pins;
  for (const [index, pin] of state.pins.entries()) {
    const favicon = icons.get(pin.url);
    if (!favicon || favicon === pin.favicon) continue;
    if (pins === state.pins) pins = [...pins];
    pins[index] = { ...pin, favicon };
  }
  const selected = state.selected.filter((id) => placed.has(id));
  const engineStart = start ? startAsk(spaces.find((space) => space.id === current), shownId) : startHolding ? asked : null;
  const next: BrowserState = {
    ...state,
    spaces,
    space: current,
    pins,
    selected,
    engineShown: shownId,
    engineWant: holding ? want : null,
    engineStart,
    duplicating: duplicating.length > 0 ? duplicating : undefined,
  };
  const isNew = (tab: EngineTab): boolean => !known.has(tabId(tab.id)) && !beside.has(tabId(tab.id)) && !placeOf(tabId(tab.id));
  return settleOpening(next, tabs.filter(isNew));
}

/** The tab a press on a Favorite opened becomes its own. The site may have sent it to another address already. */
function settleOpening(state: BrowserState, fresh: EngineTab[]): BrowserState {
  const pin = state.pins.find((each) => each.id === state.favoriteOpening);
  if (!pin) return state;
  const opened = fresh.find((tab) => tab.url === pin.url) ?? fresh.find((tab) => tab.active);
  return opened ? { ...bindFavorite(state, tabId(opened.id), pin), favoriteOpening: undefined } : state;
}

/**
 * Which new tabs are copies of the tabs `duplicating` waits for: the first new tab Chrome reports
 * at the original's address. Originals that closed stop waiting.
 */
function copiesOf(
  duplicating: readonly string[],
  tabs: EngineTab[],
  known: ReadonlyMap<string, { space: string; tab: Tab }>,
): { beside: Map<string, string>; duplicating: string[] } {
  const beside = new Map<string, string>();
  const waiting = duplicating.filter((id) => known.has(id) && tabs.some((tab) => tabId(tab.id) === id));
  const fresh = tabs.filter((tab) => !known.has(tabId(tab.id)));
  const left: string[] = [];
  for (const id of waiting) {
    const url = known.get(id)?.tab.url;
    const copy = fresh.find((tab) => tab.url === url && !beside.has(tabId(tab.id)));
    if (copy) beside.set(tabId(copy.id), id);
    else left.push(id);
  }
  return { beside, duplicating: left };
}

/** The tab of `tabs` seen last (`lastActive`), or the first. */
function lastSeen(tabs: Tab[]): string | null {
  let best: Tab | undefined;
  for (const tab of tabs) {
    if (best === undefined || (tab.lastActive ?? 0) > (best.lastActive ?? 0)) best = tab;
  }
  return best?.id ?? null;
}

/** What Chrome is asked to show at start for the shown Space: its tab, a new tab, or nothing (it shows it). */
function startAsk(space: Space | undefined, shownId: string | null): string | null {
  const tab = space?.tabs.find((t) => t.id === space.active && engineId(t.id) !== null);
  if (!tab) return START_NEW_TAB;
  return tab.id === shownId ? null : tab.id;
}

/** No `undefined` fields left from a merge. */
function clean(tab: Tab): Tab {
  return Object.fromEntries(Object.entries(tab).filter(([, value]) => value !== undefined)) as unknown as Tab;
}
