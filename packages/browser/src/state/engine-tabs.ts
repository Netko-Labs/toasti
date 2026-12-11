/**
 * Chrome's tabs into the shell's Spaces. Chrome knows tabs and windows;
 * Spaces are the shell's own, so a tab stays in the Space it first appeared
 * in (the current one), in Chrome's order. Chrome's active tab is the one
 * the page area shows, so its Space becomes the current one.
 */
import type { EngineTab } from "../bridge/protocol.ts";
import { showAddress } from "./address.ts";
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
    canGoBack: tab.back,
    canGoForward: tab.forward,
  };
}

/**
 * Chrome's tabs into the Spaces: a tab the shell knows keeps its Space, its
 * place, its pin and folder; one Chrome restored goes back where the last
 * run had it (`homes`, from `state/session.ts`: its Space, pin, folder and
 * when it was last seen); any other joins the Space being shown at the end
 * of Today (after a restore, the restored shown tab's). Chrome's active tab
 * is the one the page area shows, so its Space becomes the current one.
 */
export function applyEngineTabs(
  state: BrowserState,
  tabs: EngineTab[],
  homes: Record<string, string | Place> = {},
  at?: number,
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
  const current = shownId ? (known.get(shownId)?.space ?? placeOf(shownId)?.space ?? state.space) : state.space;
  const placed = new Map<string, { space: string; tab: Tab }>();
  for (const engineTab of tabs) {
    const fresh = fromEngine(engineTab);
    const was = known.get(fresh.id);
    if (was) {
      const { pinned, folder, lastActive } = was.tab;
      placed.set(fresh.id, { space: was.space, tab: { ...fresh, pinned, folder, lastActive } });
      continue;
    }
    const place = placeOf(fresh.id);
    const tab: Tab = {
      ...fresh,
      ...(place?.pinned ? { pinned: true } : {}),
      ...(place?.folder ? { folder: place.folder } : {}),
      ...(place?.seen !== undefined ? { lastActive: place.seen } : at !== undefined ? { lastActive: at } : {}),
    };
    placed.set(fresh.id, { space: place?.space ?? current, tab });
  }
  const spaces: Space[] = state.spaces.map((space) => {
    // Known tabs keep the shell's order; new ones follow in Chrome's.
    const kept = space.tabs.filter((tab) => placed.get(tab.id)?.space === space.id).map((tab) => placed.get(tab.id)?.tab as Tab);
    const added = [...placed.values()].filter((p) => p.space === space.id && !known.has(p.tab.id)).map((p) => p.tab);
    const mine = [...kept, ...added];
    let active = space.active;
    if (shownId && space.id === current) active = shownId;
    if (!mine.some((tab) => tab.id === active)) active = mine[0]?.id ?? null;
    return normalize({ ...space, tabs: mine.map((tab) => clean(tab)), active });
  });
  const selected = state.selected.filter((id) => placed.has(id));
  return { ...state, spaces, space: current, selected };
}

/** No `undefined` fields left from a merge. */
function clean(tab: Tab): Tab {
  return Object.fromEntries(Object.entries(tab).filter(([, value]) => value !== undefined)) as unknown as Tab;
}
