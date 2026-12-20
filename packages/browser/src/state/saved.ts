/**
 * The Spaces as the settings file keeps them (`docs/settings.md`, "Spaces"):
 * your Spaces (not the agents'), the current one, the Favorites, the
 * Cleaned up list. Which Space each of Chrome's tabs is in is the
 * session's (`session.ts`, beside this file).
 * Read leniently: what is valid is kept, the rest dropped.
 */
import { parseSpaceAppearance } from "./space-appearance.ts";
import { spaceColor } from "../palette.ts";
import { normalize } from "./spaces.ts";
import { isSpaceIcon, spaceIconFor } from "./space-icons.ts";
import type { BrowserState, CleanedTab, CleanupAfter, Folder, Pin, Space, SpaceAppearance, SpaceIcon } from "./types.ts";

export interface SavedSpace extends SpaceAppearance {
  id: string;
  name: string;
  color: string;
  icon: SpaceIcon;
  cleanup: CleanupAfter;
  folders: Folder[];
}

export interface SavedSpaces {
  current: string;
  spaces: SavedSpace[];
  favorites: Pin[];
  cleaned: CleanedTab[];
}

const CLEANUPS: readonly CleanupAfter[] = ["off", "12h", "1d", "1w"];
/** Guards against a file grown past reason. */
const MOST = { spaces: 64, favorites: 32, cleaned: 200 };

export function snapshot(state: BrowserState): SavedSpaces {
  const mine = state.spaces.filter((space) => !space.agent);
  return {
    current: mine.some((space) => space.id === state.space) ? state.space : (mine[0]?.id ?? state.space),
    spaces: mine.map(({ id, name, color, icon, cleanup, folders, accent, glass }) => ({
      id, name, color, icon, cleanup, folders, ...(accent ? { accent } : {}), ...(glass ? { glass } : {}),
    })),
    favorites: state.pins,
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
  const icon = isSpaceIcon(value.icon) ? value.icon : undefined;
  return id && name ? { id, name, open: value.open !== false, ...(icon ? { icon } : {}) } : null;
}

function parseSpace(value: unknown): SavedSpace | null {
  if (!isRecord(value)) return null;
  const id = text(value.id, 64);
  const name = text(value.name);
  // Colours saved under Dashi's names load as Toasti's nearest (`palette.ts`).
  const color = spaceColor(value.color);
  if (!id || !name || color === null) return null;
  // A letter or an old line icon loads as the nearest Phosphor icon (`space-icons.ts`).
  const icon = spaceIconFor(value.icon, name);
  const cleanup = CLEANUPS.find((entry) => entry === value.cleanup) ?? "off";
  const folders = list(value.folders, 64)
    .map(parseFolder)
    .filter((folder): folder is Folder => folder !== null);
  return { id, name, color, icon, cleanup, folders, ...parseSpaceAppearance(value) };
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
 * them and the session places them), the agents' after them.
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
  // The next generated folder, Space or Favorite must not reuse a restored id.
  const ids = [...spaces.flatMap((space) => [space.id, ...space.folders.map((f) => f.id)]), ...saved.favorites.map((p) => p.id)];
  const nextId = ids.reduce((next, id) => /^[fsp]\d{1,12}$/.test(id) ? Math.max(next, Number(id.slice(1)) + 1) : next, base.nextId);
  const agents = base.spaces.filter((space) => space.agent);
  return {
    ...base,
    nextId,
    spaces: [...spaces, ...agents],
    space: saved.current,
    pins: saved.favorites,
    cleaned: saved.cleaned,
  };
}
