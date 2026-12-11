/**
 * Chrome's tabs into the shell's Spaces. Chrome knows tabs and windows;
 * Spaces are the shell's own, so a tab stays in the Space it first appeared
 * in (the current one), in Chrome's order. Chrome's active tab is the one
 * the page area shows, so its Space becomes the current one.
 */
import type { EngineTab } from "../bridge/protocol.ts";
import { showAddress } from "./address.ts";
import { normalize } from "./spaces.ts";
import type { BrowserState, Space, Tab } from "./types.ts";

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
 * place, its pin and folder; a new one goes where the last run kept it
 * (`state.restore`, matched by address, for the tabs Chrome restores), or
 * else joins the current Space at the end of Today. Chrome's active tab is
 * the one the page area shows, so its Space becomes the current one.
 */
export function applyEngineTabs(state: BrowserState, tabs: EngineTab[], at?: number): BrowserState {
  const known = new Map<string, { space: string; tab: Tab }>();
  for (const space of state.spaces) for (const tab of space.tabs) known.set(tab.id, { space: space.id, tab });
  const restore = [...state.restore];
  const placed = new Map<string, { space: string; tab: Tab }>();
  for (const engineTab of tabs) {
    const fresh = fromEngine(engineTab);
    const was = known.get(fresh.id);
    if (was) {
      const { pinned, folder, lastActive } = was.tab;
      placed.set(fresh.id, { space: was.space, tab: { ...fresh, pinned, folder, lastActive } });
      continue;
    }
    const saved = restore.findIndex((entry) => entry.url === fresh.url && state.spaces.some((s) => s.id === entry.space));
    const entry = saved === -1 ? undefined : restore.splice(saved, 1)[0];
    const tab: Tab = {
      ...fresh,
      ...(entry?.pinned ? { pinned: true } : {}),
      ...(entry?.folder ? { folder: entry.folder } : {}),
      ...(entry?.seen !== undefined ? { lastActive: entry.seen } : at !== undefined ? { lastActive: at } : {}),
    };
    placed.set(fresh.id, { space: entry?.space ?? state.space, tab });
  }
  const shown = tabs.find((tab) => tab.active);
  const current = shown ? (placed.get(tabId(shown.id))?.space ?? state.space) : state.space;
  const spaces: Space[] = state.spaces.map((space) => {
    // Known tabs keep the shell's order; new ones follow in Chrome's.
    const kept = space.tabs.filter((tab) => placed.get(tab.id)?.space === space.id).map((tab) => placed.get(tab.id)?.tab as Tab);
    const added = [...placed.values()].filter((p) => p.space === space.id && !known.has(p.tab.id)).map((p) => p.tab);
    const mine = [...kept, ...added];
    let active = space.active;
    if (shown && space.id === current) active = tabId(shown.id);
    if (!mine.some((tab) => tab.id === active)) active = mine[0]?.id ?? null;
    const without = { ...space, tabs: mine.map((tab) => clean(tab)), active };
    return normalize(without);
  });
  const selected = state.selected.filter((id) => placed.has(id));
  return { ...state, spaces, space: current, restore, selected };
}

/** No `undefined` fields left from a merge. */
function clean(tab: Tab): Tab {
  return Object.fromEntries(Object.entries(tab).filter(([, value]) => value !== undefined)) as unknown as Tab;
}
