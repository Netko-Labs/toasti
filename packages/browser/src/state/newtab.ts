/**
 * What the new tab page shows (the experience canvas's NewTab): the sites
 * you use (your Favorites first, then the sites of the tabs you looked at
 * last), what was cleaned up or closed, and what is open in another Space.
 * Nothing is pre-placed, sponsored or fetched: it's all the shell's state.
 */
import { ago } from "./commands.ts";
import { internalPage } from "./internal.ts";
import { currentSpace } from "./reduce.ts";
import type { Action, BrowserState, Space, Tab } from "./types.ts";

/** How many sites the grid holds. */
export const SITES = 6;
/** How many rows each list shows. */
const ROWS = 3;

export interface Site {
  id: string;
  /** Short, under its tile. */
  name: string;
  url: string;
  favicon?: string;
  action: Action;
}

export interface ListRow {
  id: string;
  title: string;
  favicon?: string;
  /** When, said briefly. */
  when: string;
  action: Action;
}

export interface NewTabList {
  id: string;
  title: string;
  rows: ListRow[];
  /** The link under the rows. */
  more: { label: string; action: Action };
}

function hostOf(url: string): string | null {
  try {
    const host = new URL(url).host;
    return host === "" ? null : host.replace(/^www\./, "");
  } catch {
    return null;
  }
}

/** A site's short name from its host: its first label, capitalised ("brothnotes.org" is "Brothnotes"). */
function siteName(host: string): string {
  const first = host.split(".")[0] ?? host;
  return first.charAt(0).toUpperCase() + first.slice(1);
}

/** The most recently seen tabs of every Space, newest first, without the shell's own pages. */
function recentTabs(spaces: Space[]): Tab[] {
  return spaces
    .flatMap((space) => space.tabs)
    .filter((tab) => internalPage(tab.url) === null && hostOf(tab.url) !== null)
    .sort((a, b) => (b.lastActive ?? 0) - (a.lastActive ?? 0));
}

/** The grid: your Favorites, then the sites of the tabs seen last, one tile per site. */
export function newTabSites(state: BrowserState): Site[] {
  const sites: Site[] = [];
  const hosts = new Set<string>();
  for (const pin of state.pins) {
    const host = hostOf(pin.url);
    if (host === null || hosts.has(host)) continue;
    hosts.add(host);
    sites.push({ id: `pin:${pin.id}`, name: pin.title, url: pin.url, ...(pin.favicon ? { favicon: pin.favicon } : {}), action: { type: "openPin", pin: pin.id } });
  }
  for (const tab of recentTabs(state.spaces.filter((space) => !space.agent))) {
    const host = hostOf(tab.url);
    if (host === null || hosts.has(host)) continue;
    hosts.add(host);
    sites.push({
      id: `tab:${tab.id}`,
      name: siteName(host),
      url: tab.url,
      ...(tab.favicon ? { favicon: tab.favicon } : {}),
      action: { type: "activate", tab: tab.id },
    });
  }
  return sites.slice(0, SITES);
}

/** The cards under the grid: Recently closed (the Cleaned up list), and what is open in another Space. */
export function newTabLists(state: BrowserState, now: number): NewTabList[] {
  const lists: NewTabList[] = [];
  if (state.cleaned.length > 0) {
    lists.push({
      id: "closed",
      title: "Recently closed",
      rows: state.cleaned.slice(0, ROWS).map((tab) => ({
        id: tab.id,
        title: tab.title,
        ...(tab.favicon ? { favicon: tab.favicon } : {}),
        when: ago(tab.at, now),
        action: { type: "restoreCleaned", id: tab.id },
      })),
      more: {
        label: `Cleaned up · ${state.cleaned.length} ${state.cleaned.length === 1 ? "tab" : "tabs"}`,
        action: { type: "openCommand", newTab: false, mode: "cleaned" },
      },
    });
  }
  const here = currentSpace(state).id;
  // The other Space of yours seen most recently.
  const other = state.spaces
    .filter((space) => space.id !== here && !space.agent)
    .map((space) => ({ space, tabs: recentTabs([space]) }))
    .filter((entry) => entry.tabs.length > 0)
    .sort((a, b) => (b.tabs[0]?.lastActive ?? 0) - (a.tabs[0]?.lastActive ?? 0))[0];
  if (other) {
    lists.push({
      id: `space:${other.space.id}`,
      title: `Open in ${other.space.name}`,
      rows: other.tabs.slice(0, ROWS).map((tab) => ({
        id: tab.id,
        title: tab.title,
        ...(tab.favicon ? { favicon: tab.favicon } : {}),
        when: tab.lastActive === undefined ? "Open" : ago(tab.lastActive, now),
        action: { type: "activate", tab: tab.id },
      })),
      more: { label: `Switch to ${other.space.name}`, action: { type: "switchSpace", space: other.space.id } },
    });
  }
  return lists;
}
