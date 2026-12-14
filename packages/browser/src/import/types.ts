/**
 * What every reader gives back (`docs/import.md`): one shape for Arc, the
 * Chromium family, the Firefox family and (later) Safari, so the sheet and
 * `apply.ts` don't care where it came from. Readers are pure: files in,
 * this out; nothing is written anywhere.
 */

/** The browsers Toasti reads. */
export type BrowserKind =
  | "arc"
  | "chrome"
  | "chromium"
  | "brave"
  | "vivaldi"
  | "edge"
  | "helium"
  | "firefox"
  | "zen"
  | "safari";

export const BROWSER_NAMES: Record<BrowserKind, string> = {
  arc: "Arc",
  chrome: "Chrome",
  chromium: "Chromium",
  brave: "Brave",
  vivaldi: "Vivaldi",
  edge: "Edge",
  helium: "Helium",
  firefox: "Firefox",
  zen: "Zen",
  safari: "Safari",
};

export function browserName(browser: BrowserKind): string {
  return BROWSER_NAMES[browser];
}

export interface ImportedTab {
  title: string;
  url: string;
  /** The name the person gave it (Arc's renamed tabs), kept as a pinned tab's own name. */
  name?: string;
}

/** A folder of tabs; nested folders are flattened into one level ("Parent › Child"), as Toasti's are. */
export interface ImportedFolder {
  name: string;
  tabs: ImportedTab[];
}

/** An sRGB colour, 0–255 a channel. */
export interface Rgb {
  r: number;
  g: number;
  b: number;
}

export interface ImportedSpace {
  name: string;
  /** What the browser calls its icon (Arc's symbol or emoji, Zen's icon or emoji); mapped by `map.ts`. */
  icon: string | null;
  color: Rgb | null;
  /** Its pinned tabs outside folders. */
  pinned: ImportedTab[];
  folders: ImportedFolder[];
  /** Its open, unpinned tabs: counted, not imported (Arc archives them; Toasti's Today is for today). */
  open: number;
}

export interface ImportedBookmark {
  title: string;
  url: string;
  /** The folders it is in, outermost first. */
  path: string[];
}

/** A page in another browser's history: how often it was visited and typed, and when last (ms). */
export interface HistoryPage {
  url: string;
  title: string;
  visits: number;
  typed: number;
  last: number;
}

/** The most pages of history one import brings: the newest. */
export const MAX_HISTORY = 50000;

export interface Imported {
  browser: BrowserKind;
  spaces: ImportedSpace[];
  /** Favorites (Arc's, Zen's Essentials): Toasti's shared Favorites. */
  favorites: ImportedTab[];
  bookmarks: ImportedBookmark[];
  /** Pages in history: how many there are. */
  history: number;
  /** The pages themselves, newest first (at most `MAX_HISTORY`), for Chrome to keep (`historyImport`). */
  historyPages?: HistoryPage[];
  /** What could not be read, said plainly (for the log, never in the person's way). */
  notes: string[];
}

export function emptyImport(browser: BrowserKind): Imported {
  return { browser, spaces: [], favorites: [], bookmarks: [], history: 0, notes: [] };
}

/** Only web addresses travel: no `javascript:`, `file:`, `chrome:` or a browser's own pages. */
export function importableUrl(url: unknown): url is string {
  if (typeof url !== "string") return false;
  try {
    const parsed = new URL(url);
    return parsed.protocol === "http:" || parsed.protocol === "https:";
  } catch {
    return false;
  }
}

/** A title, or the address's host when there is none. */
export function titleOr(title: unknown, url: string): string {
  if (typeof title === "string" && title.trim() !== "") return title.trim();
  try {
    return new URL(url).host.replace(/^www\./, "") || url;
  } catch {
    return url;
  }
}
