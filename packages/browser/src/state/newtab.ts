/**
 * What the new tab page shows (the high-fidelity canvas's NewTab): the
 * greeting, the sites you use (your Favorites first, then the sites of the
 * tabs you looked at last), what was cleaned up or closed, and what is open
 * in your other Spaces.
 * Nothing is pre-placed, sponsored or fetched: it's all the shell's state.
 */
import { ago } from "./commands.ts";
import { internalPage } from "./internal.ts";
import { currentSpace } from "./reduce.ts";
import type { Action, BrowserState, Space, Tab } from "./types.ts";

/** How many sites the grid holds: one row of eight round plates. */
export const SITES = 8;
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
  /** When, said briefly, or the Space it is in. */
  when: string;
  /** The Space it is in, whose icon the row wears (From your other Spaces). */
  space?: Pick<Space, "color" | "icon" | "agent">;
  action: Action;
}

export interface NewTabList {
  id: string;
  title: string;
  rows: ListRow[];
  /** The link under the rows. */
  more?: { label: string; action: Action };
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
  // What is open in your other Spaces, seen last first, each with its Space.
  const others = state.spaces
    .filter((space) => space.id !== here && !space.agent)
    .flatMap((space) => recentTabs([space]).map((tab) => ({ tab, space })))
    .sort((a, b) => (b.tab.lastActive ?? 0) - (a.tab.lastActive ?? 0))
    .slice(0, ROWS);
  if (others.length > 0) {
    lists.push({
      id: "spaces",
      title: "From your other Spaces",
      rows: others.map(({ tab, space }) => ({
        id: tab.id,
        title: tab.title,
        ...(tab.favicon ? { favicon: tab.favicon } : {}),
        when: space.name,
        space: { color: space.color, icon: space.icon, agent: space.agent },
        action: { type: "activate", tab: tab.id },
      })),
    });
  }
  return lists;
}
