/**
 * Spaces, M2 (the owner's picks, https://claude.ai/artifact/BwJNfbXbchrUGRr8pudnDj):
 * a Space holds its tabs, pinned tabs and one-level folders, a colour and
 * an icon (one of Phosphor's, `space-icons.ts`); Favorites (`state.pins`) are shared;
 * idle tabs are cleaned up only where a Space asks (off by default), into a
 * "Cleaned up" list the command bar reopens. Pure, like `reduce.ts`, which
 * calls these.
 *
 * A Space's `tabs` are kept in the sidebar's order: its pinned tabs, then
 * each folder's, then Today's (`normalize`), so a place in the list is a
 * place in the array.
 */
import type {
  BrowserState,
  CleanedTab,
  CleanupAfter,
  DragState,
  Folder,
  Pin,
  Space,
  SpaceDraft,
  Tab,
} from "./types.ts";
import { internalPage, isEngineNewTab } from "./internal.ts";
import { guessSpaceIcon } from "./space-icons.ts";

/** How long a tab may go unseen before a Space that cleans up moves it to Cleaned up. */
export const CLEANUP_MS: Record<Exclude<CleanupAfter, "off">, number> = {
  "12h": 12 * 3600_000,
  "1d": 24 * 3600_000,
  "1w": 7 * 24 * 3600_000,
};
/** The most cleaned up tabs kept. */
export const CLEANED_KEPT = 200;

export function ownerOf(state: BrowserState, tab: string): Space | undefined {
  return state.spaces.find((space) => space.tabs.some((t) => t.id === tab));
}

/** Pinned tabs, then each folder's, then Today's; within each, the order they had. */
export function normalize(space: Space): Space {
  const folders = new Set(space.folders.map((folder) => folder.id));
  const pinned = space.tabs.filter((tab) => tab.pinned);
  const inFolders = space.folders.flatMap((folder) => space.tabs.filter((tab) => !tab.pinned && tab.folder === folder.id));
  const today = space.tabs.filter((tab) => !tab.pinned && (tab.folder === undefined || !folders.has(tab.folder)));
  return { ...space, tabs: [...pinned, ...inFolders, ...today.map(({ folder: _, ...tab }) => tab)] };
}

/** Your Spaces (numbered ⌃1–⌃9), then the agents' (after the divider). */
export function rowOrder(state: BrowserState): Space[] {
  return [...state.spaces.filter((space) => !space.agent), ...state.spaces.filter((space) => space.agent)];
}

function mapSpace(state: BrowserState, id: string, change: (space: Space) => Space): BrowserState {
  return { ...state, spaces: state.spaces.map((space) => (space.id === id ? change(space) : space)) };
}

/** A Space without these tabs; the shown one, if it goes, gives way to the one after it (or before). */
function without(space: Space, ids: ReadonlySet<string>): Space {
  const tabs = space.tabs.filter((tab) => !ids.has(tab.id));
  if (space.active === null || !ids.has(space.active)) return { ...space, tabs };
  const index = space.tabs.findIndex((tab) => tab.id === space.active);
  const after = space.tabs.slice(index + 1).find((tab) => !ids.has(tab.id));
  const before = space.tabs
    .slice(0, index)
    .reverse()
    .find((tab) => !ids.has(tab.id));
  return { ...space, tabs, active: (after ?? before)?.id ?? null };
}

/** Move tabs to a Space: at the top of its Today, unpinned, out of folders. */
export function moveTabs(state: BrowserState, ids: string[], target: string): BrowserState {
  const to = state.spaces.find((space) => space.id === target);
  if (!to) return state;
  const moving = ids
    .map((id) => state.spaces.flatMap((space) => space.tabs).find((tab) => tab.id === id))
    .filter((tab): tab is Tab => tab !== undefined && ownerOf(state, tab.id)?.id !== target);
  if (moving.length === 0) return { ...state, selected: [] };
  const gone = new Set(moving.map((tab) => tab.id));
  const landed = moving.map(({ pinned: _, folder: __, ...tab }) => tab);
  const spaces = state.spaces.map((space) => {
    if (space.id !== target) return without(space, gone);
    const pinnedAndFolders = space.tabs.filter((tab) => tab.pinned || tab.folder !== undefined);
    const today = space.tabs.filter((tab) => !tab.pinned && tab.folder === undefined);
    return normalize({
      ...space,
      tabs: [...pinnedAndFolders, ...landed, ...today],
      active: space.active ?? landed[0]?.id ?? null,
    });
  });
  return { ...state, spaces, selected: [] };
}

/**
 * Put a tab at a place in its Space's list (before `index`, counted
 * without it): it takes the section it lands in (pinned, a folder, Today).
 */
export function reorderTab(state: BrowserState, id: string, index: number): BrowserState {
  const owner = ownerOf(state, id);
  if (!owner) return state;
  const tab = owner.tabs.find((t) => t.id === id) as Tab;
  const rest = owner.tabs.filter((t) => t.id !== id);
  const at = Math.max(0, Math.min(index, rest.length));
  // The section is the one of the tab it lands before, or after at the end.
  const neighbour = rest[at] ?? rest[at - 1];
  const { pinned: _, folder: __, ...plain } = tab;
  const placed: Tab = neighbour?.pinned
    ? { ...plain, pinned: true }
    : neighbour?.folder !== undefined && (rest[at] !== undefined || at > 0)
      ? { ...plain, folder: neighbour.folder }
      : plain;
  const tabs = [...rest.slice(0, at), placed, ...rest.slice(at)];
  return mapSpace(state, owner.id, (space) => normalize({ ...space, tabs }));
}

export function pinTab(state: BrowserState, id: string, pinned: boolean): BrowserState {
  const owner = ownerOf(state, id);
  if (!owner) return state;
  return mapSpace(state, owner.id, (space) =>
    normalize({
      ...space,
      tabs: space.tabs.map((tab) => {
        if (tab.id !== id) return tab;
        const { pinned: _, folder: __, name: ___, home: ____, ...plain } = tab;
        // Pinned, it keeps this page as its own; unpinned, it is a plain tab again.
        return pinned ? { ...plain, pinned: true, home: tab.url } : plain;
      }),
    }),
  );
}

/** The tile owns one exact match in this Space. Separate copies stay reachable as rows. */
export function favoriteTab(space: Space, pin: Pin): Tab | undefined {
  return space.tabs.find((tab) => tab.url === pin.url);
}

/** A Favorite replaces its tab's row, without changing session order or folder membership. */
export function sidebarTabs(space: Space, pins: readonly Pin[]): Tab[] {
  const tiled = new Set(pins.map((pin) => favoriteTab(space, pin)?.id));
  return space.tabs.filter((tab) => !tiled.has(tab.id));
}

/** A tab that plays a Favorite's site, in any Space, for the speaker on its tile; none when nothing there plays. */
export function favoritePlaying(state: BrowserState, pin: Pin): Tab | undefined {
  const site = hostOf(pin.url);
  if (site === null) return undefined;
  return state.spaces.flatMap((space) => space.tabs).find((tab) => tab.audible === true && hostOf(tab.url) === site);
}

function hostOf(url: string): string | null {
  try {
    const host = new URL(url).host;
    return host === "" ? null : host.replace(/^www\./, "");
  } catch {
    return null;
  }
}

/** What a tab's row says: a pinned tab's own name, else its page's title. */
export function tabLabel(tab: Tab): string {
  return tab.name ?? tab.title;
}

/** A pinned tab's own name; empty gives it its page's title back. Other tabs aren't named. */
export function renameTab(state: BrowserState, id: string, name: string): BrowserState {
  const owner = ownerOf(state, id);
  if (!owner) return state;
  const trimmed = name.trim();
  return mapSpace(state, owner.id, (space) => ({
    ...space,
    tabs: space.tabs.map((tab) => {
      if (tab.id !== id || !tab.pinned) return tab;
      const { name: _, ...plain } = tab;
      return trimmed === "" ? plain : { ...plain, name: trimmed };
    }),
  }));
}

/** A folder's new name; an empty one keeps the old. */
export function renameFolder(state: BrowserState, id: string, name: string): BrowserState {
  const trimmed = name.trim();
  if (trimmed === "") return state;
  return {
    ...state,
    spaces: state.spaces.map((space) => ({
      ...space,
      folders: space.folders.map((folder) => (folder.id === id ? { ...folder, name: trimmed } : folder)),
    })),
  };
}

/** A pinned tab now on another page than its own: "Back to the pinned page" and "Pin this page instead" apply. */
export function awayFromHome(tab: Tab): boolean {
  return tab.pinned === true && tab.home !== undefined && tab.home !== tab.url;
}

/** "Pin this page instead": the page it shows becomes its own. */
export function pinHere(state: BrowserState, id: string): BrowserState {
  return mapTab(state, id, (tab) => (awayFromHome(tab) ? { ...tab, home: tab.url } : tab));
}

function mapTab(state: BrowserState, id: string, change: (tab: Tab) => Tab): BrowserState {
  const owner = ownerOf(state, id);
  if (!owner) return state;
  return mapSpace(state, owner.id, (space) => ({ ...space, tabs: space.tabs.map((tab) => (tab.id === id ? change(tab) : tab)) }));
}

/** A new folder in the first tab's Space, holding those of these tabs that are in it. */
export function newFolder(state: BrowserState, ids: string[]): BrowserState {
  // With no tabs, an empty folder in the shown Space (the sidebar's menu).
  const owner = ids.length > 0 ? ownerOf(state, ids[0] as string) : state.spaces.find((space) => space.id === state.space);
  if (!owner) return state;
  const id = `f${state.nextId}`;
  const name = `Folder ${owner.folders.length + 1}`;
  const into = new Set(ids);
  return mapSpace({ ...state, nextId: state.nextId + 1, selected: [] }, owner.id, (space) =>
    normalize({
      ...space,
      folders: [...space.folders, { id, name, open: true }],
      tabs: space.tabs.map((tab) => {
        if (!into.has(tab.id)) return tab;
        const { pinned: _, ...rest } = tab;
        return { ...rest, folder: id };
      }),
    }),
  );
}

/**
 * "Move to folder ›": those of these tabs in the folder's Space go into it, last in it, unpinned,
 * and the folder opens so they show. Tabs in other Spaces stay where they are.
 */
export function moveToFolder(
  state: BrowserState,
  ids: readonly string[],
  folder: string,
  source: "menu" | "drop" = "menu",
): BrowserState {
  const owner = state.spaces.find((space) => space.folders.some((f) => f.id === folder));
  if (!owner) return state;
  // A drop can also reorder tabs to the end of their own folder.
  const into = new Set(ids);
  const moving = (tab: Tab): boolean => into.has(tab.id) && (source === "drop" || tab.folder !== folder);
  const moved = owner.tabs.filter(moving).map(({ pinned: _, ...tab }) => ({ ...tab, folder }));
  if (moved.length === 0) return state;
  return mapSpace({ ...state, selected: [] }, owner.id, (space) =>
    normalize({
      ...space,
      folders: space.folders.map((f) => (f.id === folder ? { ...f, open: true } : f)),
      tabs: [...space.tabs.filter((tab) => !moving(tab)), ...moved],
    }),
  );
}

/** The folders "Move to folder ›" lists for these tabs: their Space's, but not the one they are all in. */
export function folderTargets(space: Space, ids: readonly string[]): Folder[] {
  const tabs = space.tabs.filter((tab) => ids.includes(tab.id));
  const home = tabs.length > 0 && tabs.every((tab) => tab.folder === tabs[0]?.folder) ? tabs[0]?.folder : undefined;
  return space.folders.filter((folder) => folder.id !== home);
}

export function toggleFolder(state: BrowserState, id: string): BrowserState {
  return {
    ...state,
    spaces: state.spaces.map((space) => ({
      ...space,
      folders: space.folders.map((folder) => (folder.id === id ? { ...folder, open: !folder.open } : folder)),
    })),
  };
}

export function leaveFolder(state: BrowserState, id: string): BrowserState {
  const owner = ownerOf(state, id);
  if (!owner) return state;
  return mapSpace(state, owner.id, (space) =>
    normalize({
      ...space,
      tabs: space.tabs.map((tab) => {
        if (tab.id !== id) return tab;
        const { folder: _, ...rest } = tab;
        return rest;
      }),
    }),
  );
}

/** Delete a folder: its tabs go back to Today. */
export function deleteFolder(state: BrowserState, id: string): BrowserState {
  return {
    ...state,
    spaces: state.spaces.map((space) =>
      space.folders.some((folder) => folder.id === id)
        ? normalize({ ...space, folders: space.folders.filter((folder) => folder.id !== id) })
        : space,
    ),
  };
}

/** ❖ click toggles a tab in the selection; ⇧ click adds the range from the last one picked (or the shown tab). */
export function selectTab(state: BrowserState, id: string, how: "toggle" | "range"): BrowserState {
  const owner = ownerOf(state, id);
  if (!owner) return state;
  const ids = sidebarTabs(owner, state.pins).map((tab) => tab.id);
  if (!ids.includes(id)) return state;
  const mine = state.selected.filter((tab) => ids.includes(tab));
  if (how === "toggle") {
    return { ...state, selected: mine.includes(id) ? mine.filter((tab) => tab !== id) : [...mine, id] };
  }
  const anchor = mine.at(-1) ?? (owner.active && ids.includes(owner.active) ? owner.active : id);
  const [from, to] = [ids.indexOf(anchor), ids.indexOf(id)].sort((a, b) => a - b) as [number, number];
  const range = ids.slice(Math.max(0, from), to + 1);
  return { ...state, selected: [...mine.filter((tab) => !range.includes(tab)), ...range] };
}

/** The tabs a Space would clean up now: unseen past its time, never pinned, shown, playing or an agent's. */
export function idleTabs(state: BrowserState, now: number): { space: Space; tab: Tab }[] {
  return state.spaces.flatMap((space) => {
    if (space.cleanup === "off" || space.agent) return [];
    const limit = CLEANUP_MS[space.cleanup];
    return space.tabs
      .filter(
        (tab) => !tab.pinned && !tab.audible && tab.id !== space.active && tab.lastActive !== undefined && now - tab.lastActive > limit,
      )
      .map((tab) => ({ space, tab }));
  });
}

function cleanedFrom(tab: Tab, space: string, at: number): CleanedTab {
  return {
    id: `c${tab.id}-${at}`,
    title: tab.title,
    url: tab.url,
    ...(tab.favicon ? { favicon: tab.favicon } : {}),
    space,
    at,
  };
}

/** Whether a closed tab is worth reopening: not a blank page or one of Toasti's own. */
function reopenable(url: string): boolean {
  const trimmed = url.trim();
  return trimmed !== "" && trimmed !== "about:blank" && internalPage(trimmed) === null && !isEngineNewTab(trimmed);
}

/**
 * A tab the person closes goes to the top of Cleaned up, so the new tab
 * page's "Recently closed", the command bar and ❖⇧T can open it again.
 */
export function rememberClosed(state: BrowserState, id: string, at: number): BrowserState {
  const entry = closedEntry(state, id, at);
  return entry ? keepClosed(state, entry) : state;
}

/** What Cleaned up would keep of tab `id` closed now, or null for a blank tab, one of Toasti's own, or none. */
export function closedEntry(state: BrowserState, id: string, at: number): CleanedTab | null {
  const owner = ownerOf(state, id);
  const tab = owner?.tabs.find((t) => t.id === id);
  return owner && tab && reopenable(tab.url) ? cleanedFrom(tab, owner.id, at) : null;
}

/** `entry` at the top of Cleaned up. */
export function keepClosed(state: BrowserState, entry: CleanedTab): BrowserState {
  // Closed again before Chrome reported it gone (a second ❖W): it's remembered already.
  const last = state.cleaned[0];
  const from = entry.id.slice(0, entry.id.lastIndexOf("-") + 1);
  if (last && last.id.startsWith(from) && last.url === entry.url) return state;
  return { ...state, cleaned: [entry, ...state.cleaned].slice(0, CLEANED_KEPT) };
}

export function sweep(state: BrowserState, now: number): BrowserState {
  const idle = idleTabs(state, now);
  if (idle.length === 0) return state;
  const gone = new Set(idle.map(({ tab }) => tab.id));
  const cleaned = [...idle.map(({ space, tab }) => cleanedFrom(tab, space.id, now)), ...state.cleaned];
  return {
    ...state,
    spaces: state.spaces.map((space) => without(space, gone)),
    cleaned: cleaned.slice(0, CLEANED_KEPT),
    selected: state.selected.filter((id) => !gone.has(id)),
  };
}

/** Delete a Space: its tabs go to Cleaned up. The last of your Spaces stays. */
export function deleteSpace(state: BrowserState, id: string, now: number): BrowserState {
  const space = state.spaces.find((s) => s.id === id);
  if (!space || (!space.agent && state.spaces.filter((s) => !s.agent).length <= 1)) return state;
  const spaces = state.spaces.filter((s) => s.id !== id);
  const cleaned = [...space.tabs.map((tab) => cleanedFrom(tab, id, now)), ...state.cleaned].slice(0, CLEANED_KEPT);
  const current = state.space === id ? (rowOrder({ ...state, spaces })[0]?.id ?? state.space) : state.space;
  return { ...state, spaces, cleaned, space: current, overlay: null, selected: [] };
}

/** The sheet's start: a new Space (taking these tabs), or the one edited as it is. */
export function draftFor(state: BrowserState, space: string | null, tabs: string[] = []): SpaceDraft {
  const editing = space === null ? undefined : state.spaces.find((s) => s.id === space);
  if (editing) {
    return {
      space: editing.id,
      name: editing.name,
      color: editing.color,
      icon: editing.icon,
      cleanup: editing.cleanup,
      accent: editing.accent,
      glass: editing.glass,
      tabs: [],
    };
  }
  return { space: null, name: "", color: freeColor(state), icon: null, cleanup: state.prefs.cleanup, tabs };
}

/** The first Space colour no Space wears yet, for a new one. */
export function freeColor(state: BrowserState): string {
  const used = new Set(state.spaces.map((s) => s.color));
  return ["sky", "marmalade", "avocado", "jam", "peppermint", "fig", "basil", "crust", "slate", "pepper"].find((c) => !used.has(c)) ?? "sky";
}

/** Save the sheet: make the Space (and go to it, with its tabs) or change the one edited. */
export function saveDraft(state: BrowserState, draft: SpaceDraft): BrowserState {
  const name = draft.name.trim() || "Untitled";
  if (draft.space !== null) {
    return {
      ...mapSpace(state, draft.space, (space) => ({
        ...space,
        name,
        color: draft.color,
        icon: draft.icon ?? guessSpaceIcon(draft.name),
        cleanup: draft.cleanup,
        accent: draft.accent,
        glass: draft.glass,
      })),
      overlay: null,
    };
  }
  const id = `s${state.nextId}`;
  const made: Space = {
    id,
    name,
    color: draft.color,
    icon: draft.icon ?? guessSpaceIcon(draft.name),
    cleanup: draft.cleanup,
    accent: draft.accent,
    glass: draft.glass,
    tabs: [],
    folders: [],
    active: null,
  };
  // Yours come before the agents'.
  const agentsAt = state.spaces.findIndex((space) => space.agent);
  const spaces =
    agentsAt === -1 ? [...state.spaces, made] : [...state.spaces.slice(0, agentsAt), made, ...state.spaces.slice(agentsAt)];
  const withSpace = { ...state, spaces, nextId: state.nextId + 1, overlay: null };
  return { ...moveTabs(withSpace, draft.tabs, id), space: id };
}

/** A drop on a Space or folder carries the selection when it includes the dragged tab. */
export function dropTab(state: BrowserState, drag: DragState | null): BrowserState {
  const settled = { ...state, drag: null };
  if (!drag?.over) return settled;
  if ("space" in drag.over || "folder" in drag.over) {
    const tabs = state.selected.includes(drag.tab) ? state.selected : [drag.tab];
    return "folder" in drag.over
      ? moveToFolder(settled, tabs, drag.over.folder, "drop")
      : moveTabs(settled, tabs, drag.over.space);
  }
  // Onto the page: the tab opens in split view (`splitWith`, which the row sends as it drops).
  if ("split" in drag.over) return settled;
  return reorderTab(settled, drag.tab, drag.over.index);
}
