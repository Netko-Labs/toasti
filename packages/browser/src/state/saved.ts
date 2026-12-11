/**
 * The Spaces as the settings file keeps them (`docs/settings.md`, "Spaces"):
 * your Spaces (not the agents'), the current one, the Favorites, the
 * Cleaned up list, and, with Chrome, each tab's Space in Chrome's order so
 * the tabs Chrome restores find their Space again (`engine-tabs.ts`).
 * Read leniently: what is valid is kept, the rest dropped.
 */
import { isSpaceColor } from "../palette.ts";
import { normalize } from "./spaces.ts";
import type { BrowserState, CleanedTab, CleanupAfter, Folder, Pin, SavedTab, Space, SpaceIcon } from "./types.ts";

export interface SavedSpace {
  id: string;
  name: string;
  color: string;
  icon: SpaceIcon | null;
  cleanup: CleanupAfter;
  folders: Folder[];
}

export interface SavedSpaces {
  current: string;
  spaces: SavedSpace[];
  favorites: Pin[];
  /** With Chrome: every tab's Space, pin and folder, in order. */
  tabs: SavedTab[];
  cleaned: CleanedTab[];
}

export const SPACE_ICONS: readonly SpaceIcon[] = ["home", "bag", "book", "code", "plane", "star", "cart", "leaf"];
const CLEANUPS: readonly CleanupAfter[] = ["off", "12h", "1d", "1w"];
/** Guards against a file grown past reason. */
const MOST = { spaces: 64, favorites: 32, tabs: 2000, cleaned: 200 };

export function snapshot(state: BrowserState): SavedSpaces {
  const mine = state.spaces.filter((space) => !space.agent);
  return {
    current: mine.some((space) => space.id === state.space) ? state.space : (mine[0]?.id ?? state.space),
    spaces: mine.map(({ id, name, color, icon, cleanup, folders }) => ({ id, name, color, icon, cleanup, folders })),
    favorites: state.pins,
    tabs: state.engine
      ? mine.flatMap((space) =>
          space.tabs.map((tab) => ({
            url: tab.url,
            space: space.id,
            ...(tab.pinned ? { pinned: true } : {}),
            ...(tab.folder ? { folder: tab.folder } : {}),
            ...(tab.lastActive !== undefined ? { seen: tab.lastActive } : {}),
          })),
        )
      : [],
    cleaned: state.cleaned.map(slimCleaned),
  };
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);
const text = (value: unknown, most = 200): string | null =>
  typeof value === "string" && value.length > 0 && value.length <= most ? value : null;
const list = (value: unknown, most: number): unknown[] => (Array.isArray(value) ? value.slice(0, most) : []);

function parseFolder(value: unknown): Folder | null {
  if (!isRecord(value)) return null;
  const id = text(value.id, 64);
  const name = text(value.name);
  return id && name ? { id, name, open: value.open !== false } : null;
}

function parseSpace(value: unknown): SavedSpace | null {
  if (!isRecord(value)) return null;
  const id = text(value.id, 64);
  const name = text(value.name);
  if (!id || !name || !isSpaceColor(value.color)) return null;
  const icon = SPACE_ICONS.find((entry) => entry === value.icon) ?? null;
  const cleanup = CLEANUPS.find((entry) => entry === value.cleanup) ?? "off";
  const folders = list(value.folders, 64)
    .map(parseFolder)
    .filter((folder): folder is Folder => folder !== null);
  return { id, name, color: value.color, icon, cleanup, folders };
}

function parsePin(value: unknown): Pin | null {
  if (!isRecord(value)) return null;
  const id = text(value.id, 64);
  const title = text(value.title, 500);
  const url = text(value.url, 8192);
  if (!id || !title || !url) return null;
  const favicon = text(value.favicon, 400_000);
  return { id, title, url, ...(favicon ? { favicon } : {}) };
}

function parseTab(value: unknown): SavedTab | null {
  if (!isRecord(value)) return null;
  const url = text(value.url, 8192);
  const space = text(value.space, 64);
  if (!url || !space) return null;
  const folder = text(value.folder, 64);
  const seen = typeof value.seen === "number" && Number.isFinite(value.seen) ? value.seen : undefined;
  return {
    url,
    space,
    ...(value.pinned === true ? { pinned: true } : {}),
    ...(folder ? { folder } : {}),
    ...(seen !== undefined ? { seen } : {}),
  };
}

function parseCleaned(value: unknown): CleanedTab | null {
  if (!isRecord(value)) return null;
  const id = text(value.id, 128);
  const title = text(value.title, 500);
  const url = text(value.url, 8192);
  const space = text(value.space, 64);
  if (!id || !title || !url || !space || typeof value.at !== "number" || !Number.isFinite(value.at)) return null;
  // Chrome's favicons are large: Cleaned up keeps the address and title, and the stub's marks.
  const favicon = typeof value.favicon === "string" && value.favicon.startsWith("mark:") ? value.favicon : undefined;
  return { id, title, url, space, at: value.at, ...(favicon ? { favicon } : {}) };
}

/** The Spaces in the file, or undefined when there are none worth keeping. */
export function parseSavedSpaces(value: unknown): SavedSpaces | undefined {
  if (!isRecord(value)) return undefined;
  const seen = new Set<string>();
  const spaces = list(value.spaces, MOST.spaces)
    .map(parseSpace)
    .filter((space): space is SavedSpace => space !== null && !seen.has(space.id) && (seen.add(space.id), true));
  if (spaces.length === 0) return undefined;
  const current = text(value.current, 64);
  return {
    current: current && seen.has(current) ? current : (spaces[0] as SavedSpace).id,
    spaces,
    favorites: list(value.favorites, MOST.favorites)
      .map(parsePin)
      .filter((pin): pin is Pin => pin !== null),
    tabs: list(value.tabs, MOST.tabs)
      .map(parseTab)
      .filter((tab): tab is SavedTab => tab !== null && seen.has(tab.space)),
    cleaned: list(value.cleaned, MOST.cleaned)
      .map(parseCleaned)
      .filter((tab): tab is CleanedTab => tab !== null),
  };
}

/** What Cleaned up keeps of a tab in the file (no Chrome favicon: they are large). */
export function slimCleaned(tab: CleanedTab): CleanedTab {
  if (!tab.favicon || tab.favicon.startsWith("mark:")) return tab;
  const { favicon: _, ...rest } = tab;
  return rest;
}

/**
 * The start state with the kept Spaces: yours as they were (the stub's
 * tabs where a stub Space is kept; with Chrome, none until Chrome reports
 * them and `restore` places them), the agents' after them.
 */
export function withSaved(base: BrowserState, saved: SavedSpaces | undefined): BrowserState {
  if (!saved) return base;
  const stub = new Map(base.spaces.map((space) => [space.id, space]));
  const spaces: Space[] = saved.spaces.map((kept) => {
    const tabs = base.engine ? [] : (stub.get(kept.id)?.tabs ?? []);
    const folderIds = new Set(kept.folders.map((folder) => folder.id));
    const fitting = tabs.map((tab) => {
      if (!tab.folder || folderIds.has(tab.folder)) return tab;
      const { folder: _, ...rest } = tab;
      return rest;
    });
    return normalize({ ...kept, tabs: fitting, active: stub.get(kept.id)?.active ?? fitting[0]?.id ?? null });
  });
  const agents = base.spaces.filter((space) => space.agent);
  return {
    ...base,
    spaces: [...spaces, ...agents],
    space: saved.current,
    pins: saved.favorites,
    cleaned: saved.cleaned,
    restore: base.engine ? saved.tabs : [],
  };
}
