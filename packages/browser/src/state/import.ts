/**
 * Bringing another browser's things into Toasti (`docs/import.md`): its
 * Spaces (with the nearest icon and colour), their pinned tabs and folders,
 * and its Favorites. Nothing the person has is changed: imported Spaces are
 * added after theirs (a name already taken gets the browser's name after
 * it), and a Favorite already there isn't added twice. The whole import is
 * one undo (`undoImport`) for as long as Toasti runs.
 *
 * Without Chrome (the stub) the tabs are made here. With Chrome, Chrome
 * opens them behind the shown tab (`bridge/commands.ts`) and they wait in
 * `importWaiting` until Chrome reports them, to be placed in their Space,
 * pinned or in their folder (`importHomes`, as a restored session's are).
 */
import type { EngineTab } from "../bridge/protocol.ts";
import { colorFor, iconFor } from "../import/map.ts";
import { browserName, type Imported, type ImportedTab } from "../import/types.ts";
import { tabId } from "./engine-tabs.ts";
import { type ImportLibrary, librarySent } from "./import-result.ts";
import { guessSpaceIcon, isSpaceIcon } from "./space-icons.ts";
import { freeColor, normalize } from "./spaces.ts";
import type { BrowserState, Folder, Pin, Place, Space, SpaceIcon, Tab } from "./types.ts";

/** What the person keeps on in the sheet. */
export interface ImportPicks {
  /** Each Space as a Space of Toasti's; off, their tabs and folders go to the Space shown. */
  spaces: boolean;
  /** Pinned tabs and folders. */
  tabs: boolean;
  favorites: boolean;
  /** Bookmarks, into Chrome's bookmarks in a folder "Imported from …" (on unless set off). */
  bookmarks?: boolean;
  /** History, into Chrome's history (on unless set off). */
  history?: boolean;
}

/** What the last import added, for its one undo. */
export interface ImportRecord {
  from: string;
  spaces: string[];
  pins: string[];
  /** Folders it added to a Space that was already there (Spaces off). */
  folders: string[];
  /** Tabs it added to a Space that was already there; Chrome's join as they arrive. */
  tabs: string[];
  /** The counts the sheet says once it is done. */
  counts: { spaces: number; tabs: number; folders: number; favorites: number };
  /** And what went to Chrome's bookmarks and history, which undo leaves. */
  library: ImportLibrary;
}

/** A tab Chrome is opening for the import, and where it goes once Chrome reports it. */
export interface ImportWaiting {
  url: string;
  place: Place;
  /** Not the import's: a link opened in another Space (`openInSpace`), which undoing an import leaves. */
  link?: true;
}

/** An imported Space's icon: the Phosphor icon its own icon or name maps to (`import/map.ts`) when it is a Space icon, else its name's guess. */
function importedIcon(icon: string | null, name: string): SpaceIcon {
  const phosphor = iconFor(icon, name);
  return isSpaceIcon(phosphor) ? phosphor : guessSpaceIcon(name);
}

/** One address however a browser wrote it (`https://a.example` and `https://a.example/` are one). */
export function sameUrl(url: string): string {
  try {
    return new URL(url).href;
  } catch {
    return url;
  }
}

/** `name`, or `name (Arc)`, `name (Arc) 2`… when one of `taken` has it (case aside). */
export function freeName(name: string, from: string, taken: readonly string[]): string {
  const used = new Set(taken.map((n) => n.toLowerCase()));
  if (!used.has(name.toLowerCase())) return name;
  const base = `${name} (${from})`;
  if (!used.has(base.toLowerCase())) return base;
  for (let n = 2; ; n++) if (!used.has(`${base} ${n}`.toLowerCase())) return `${base} ${n}`;
}

/** What an import of `data` with `picks` would bring, for the sheet's counts. */
export function importCounts(data: Imported): { spaces: number; tabs: number; folders: number; favorites: number; bookmarks: number; history: number } {
  return {
    spaces: data.spaces.length,
    tabs: data.spaces.reduce((n, s) => n + s.pinned.length + s.folders.reduce((m, f) => m + f.tabs.length, 0), 0),
    folders: data.spaces.reduce((n, s) => n + s.folders.length, 0),
    favorites: data.favorites.length,
    bookmarks: data.bookmarks.length,
    history: data.history,
  };
}

/** `request`: Chrome answers for the bookmarks and history with it (`importKept`). */
export function importInto(state: BrowserState, data: Imported, picks: ImportPicks, request?: number): BrowserState {
  const from = browserName(data.browser);
  let nextId = state.nextId;
  const record: ImportRecord = { from, spaces: [], pins: [], folders: [], tabs: [], counts: { spaces: 0, tabs: 0, folders: 0, favorites: 0 }, library: librarySent(data, picks, request) };
  const waiting: ImportWaiting[] = [];
  const spaces = [...state.spaces];
  const agentsAt = () => {
    const at = spaces.findIndex((space) => space.agent);
    return at === -1 ? spaces.length : at;
  };
  const shown = state.space;

  /** Puts `tab` into Space `space` (made here, or the shown one): a tab now, or one Chrome will open. */
  const addTab = (space: Space, tab: ImportedTab, how: { pinned?: boolean; folder?: string }, own: boolean): Space => {
    const url = sameUrl(tab.url);
    record.counts.tabs += 1;
    if (state.engine) {
      const place: Place = {
        space: space.id,
        ...(how.pinned ? { pinned: true, home: url, ...(tab.name ? { name: tab.name } : {}) } : {}),
        ...(how.folder ? { folder: how.folder } : {}),
      };
      waiting.push({ url, place });
      return space;
    }
    const made: Tab = {
      id: `t${nextId++}`,
      title: tab.title,
      url,
      ...(how.pinned ? { pinned: true, home: url, ...(tab.name ? { name: tab.name } : {}) } : {}),
      ...(how.folder ? { folder: how.folder } : {}),
    };
    if (!own) record.tabs.push(made.id);
    return { ...space, tabs: [...space.tabs, made] };
  };
  const fill = (space: Space, source: Imported["spaces"][number], own: boolean, prefix: string): Space => {
    let filled = space;
    for (const tab of source.pinned) filled = addTab(filled, tab, { pinned: true }, own);
    for (const folder of source.folders) {
      const made: Folder = { id: `f${nextId++}`, name: prefix + folder.name, open: false };
      if (!own) record.folders.push(made.id);
      record.counts.folders += 1;
      filled = { ...filled, folders: [...filled.folders, made] };
      for (const tab of folder.tabs) filled = addTab(filled, tab, { folder: made.id }, own);
    }
    return normalize(filled);
  };

  if (picks.spaces) {
    for (const source of data.spaces) {
      const taken = spaces.filter((s) => !s.agent).map((s) => s.name);
      const made: Space = {
        id: `s${nextId++}`,
        name: freeName(source.name, from, taken),
        color: colorFor(source.color) ?? freeColor({ ...state, spaces }),
        icon: importedIcon(source.icon, source.name),
        cleanup: state.prefs.cleanup,
        tabs: [],
        folders: [],
        active: null,
      };
      const filled = picks.tabs ? fill(made, source, true, "") : made;
      spaces.splice(agentsAt(), 0, { ...filled, active: filled.tabs[0]?.id ?? null });
      record.spaces.push(made.id);
      record.counts.spaces += 1;
    }
  } else if (picks.tabs) {
    // Spaces off: every pinned tab and folder joins the Space shown, its folders named after their Space.
    const many = data.spaces.length > 1;
    const at = spaces.findIndex((s) => s.id === shown);
    if (at !== -1) {
      let space = spaces[at] as Space;
      for (const source of data.spaces) space = fill(space, source, false, many ? `${source.name} › ` : "");
      spaces[at] = space;
    }
  }

  let pins = state.pins;
  if (picks.favorites) {
    const have = new Set(pins.map((pin) => sameUrl(pin.url)));
    const added: Pin[] = [];
    for (const tab of data.favorites) {
      const url = sameUrl(tab.url);
      if (have.has(url)) continue;
      have.add(url);
      added.push({ id: `p${nextId++}`, title: tab.title, url });
    }
    record.pins = added.map((pin) => pin.id);
    record.counts.favorites = added.length;
    pins = [...pins, ...added];
  }

  return {
    ...state,
    spaces,
    pins,
    nextId,
    lastImport: record,
    importWaiting: [...(state.importWaiting ?? []), ...waiting],
  };
}

/** Takes the last import back: its Spaces (and their tabs), its Favorites, and what it put in the Space shown. */
export function undoImport(state: BrowserState): BrowserState {
  const record = state.lastImport;
  if (!record) return state;
  const gone = new Set(record.spaces);
  const tabs = new Set(record.tabs);
  const folders = new Set(record.folders);
  const pins = new Set(record.pins);
  const spaces = state.spaces
    .filter((space) => !gone.has(space.id))
    .map((space) => {
      if (!space.tabs.some((tab) => tabs.has(tab.id)) && !space.folders.some((f) => folders.has(f.id))) return space;
      const kept = space.tabs.filter((tab) => !tabs.has(tab.id));
      return normalize({
        ...space,
        tabs: kept,
        folders: space.folders.filter((f) => !folders.has(f.id)),
        active: kept.some((tab) => tab.id === space.active) ? space.active : (kept[0]?.id ?? null),
      });
    });
  const current = spaces.some((s) => s.id === state.space) ? state.space : (spaces.find((s) => !s.agent)?.id ?? state.space);
  return {
    ...state,
    spaces,
    space: current,
    pins: state.pins.filter((pin) => !pins.has(pin.id)),
    lastImport: null,
    importWaiting: [],
  };
}

/**
 * The places of Chrome's new tabs that the import is waiting for, by
 * address, in order; and the waiting list without them. A tab Chrome
 * opened for the import into a Space that was already there joins
 * `lastImport.tabs`, so undo closes it.
 */
export function importHomes(state: BrowserState, tabs: EngineTab[]): { homes: Record<string, Place>; state: BrowserState } {
  const waiting = state.importWaiting ?? [];
  if (waiting.length === 0) return { homes: {}, state };
  const known = new Set(state.spaces.flatMap((space) => space.tabs.map((tab) => tab.id)));
  const left = [...waiting];
  const homes: Record<string, Place> = {};
  const joined: string[] = [];
  for (const tab of tabs) {
    const id = tabId(tab.id);
    if (known.has(id)) continue;
    const at = left.findIndex((w) => w.url === sameUrl(tab.url));
    if (at === -1) continue;
    const [match] = left.splice(at, 1) as [ImportWaiting];
    homes[id] = match.place;
    if (!match.link && state.lastImport && !state.lastImport.spaces.includes(match.place.space)) joined.push(id);
  }
  if (left.length === waiting.length) return { homes, state };
  const lastImport = state.lastImport && joined.length > 0 ? { ...state.lastImport, tabs: [...state.lastImport.tabs, ...joined] } : state.lastImport;
  return { homes, state: { ...state, importWaiting: left, lastImport } };
}

/** The addresses Chrome should open for what `importInto` just added (the waiting list's new end). */
export function importOpens(before: BrowserState, after: BrowserState): string[] {
  const was = before.importWaiting?.length ?? 0;
  return (after.importWaiting ?? []).slice(was).map((w) => w.url);
}

/** The tabs undo closes in Chrome: the import's Spaces' and those it put in other Spaces. */
export function importTabs(state: BrowserState): string[] {
  const record = state.lastImport;
  if (!record) return [];
  const gone = new Set(record.spaces);
  return [
    ...state.spaces.filter((space) => gone.has(space.id)).flatMap((space) => space.tabs.map((tab) => tab.id)),
    ...record.tabs,
  ];
}
