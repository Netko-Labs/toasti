/**
 * Chrome's tabs into the shell's Spaces. Chrome knows tabs and windows;
 * Spaces are the shell's own, so a tab stays in the Space it first appeared
 * in (the current one), in Chrome's order. Chrome's active tab is the one
 * the page area shows, so its Space becomes the current one.
 */
import type { EngineTab } from "../bridge/protocol.ts";
import { showAddress } from "./address.ts";
import type { BrowserState, Space, Tab } from "./types.ts";

const COLORS = ["#3F8F5A", "#0087C7", "#C66F22", "#3D7AB0", "#6F8A2A", "#D0596F", "#2B8597"];

/** The shell's id for Chrome's tab. */
export const tabId = (engineId: number): string => `e${engineId}`;

/** Chrome's id for the shell's tab; null for one Chrome doesn't own. */
export function engineId(id: string): number | null {
  if (!id.startsWith("e")) return null;
  const value = Number(id.slice(1));
  return Number.isInteger(value) ? value : null;
}

function hash(text: string): number {
  let value = 0;
  for (const char of text) value = (value * 31 + (char.codePointAt(0) ?? 0)) >>> 0;
  return value;
}

export function fromEngine(tab: EngineTab): Tab {
  const host = showAddress(tab.url).host;
  const title = tab.title || host || "New tab";
  return {
    id: tabId(tab.id),
    title,
    url: tab.url,
    color: COLORS[hash(host) % COLORS.length] as string,
    letter: (host.replace(/^www\./, "").match(/[\p{L}\p{N}]/u)?.[0] ?? "·").toUpperCase(),
    loading: tab.loading,
    favicon: tab.favicon,
    progress: tab.progress,
    crashed: tab.crashed,
    canGoBack: tab.back,
    canGoForward: tab.forward,
  };
}

export function applyEngineTabs(
  state: BrowserState,
  tabs: EngineTab[],
  restored: Record<string, string> = {},
): BrowserState {
  const home = new Map<string, string>(Object.entries(restored));
  for (const space of state.spaces) for (const tab of space.tabs) home.set(tab.id, space.id);
  const shown = tabs.find((tab) => tab.active);
  const current = shown ? (home.get(tabId(shown.id)) ?? state.space) : state.space;
  const spaces: Space[] = state.spaces.map((space) => {
    const mine = tabs
      // A tab the shell hasn't seen joins the Space being shown (after a restore, the restored one's).
      .filter((tab) => (home.get(tabId(tab.id)) ?? current) === space.id)
      .map(fromEngine);
    let active = space.active;
    if (shown && space.id === current) active = tabId(shown.id);
    if (!mine.some((tab) => tab.id === active)) active = mine[0]?.id ?? null;
    return { ...space, tabs: mine, active };
  });
  return { ...state, spaces, space: current };
}
