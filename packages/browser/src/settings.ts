/**
 * What Toasti keeps between runs (docs/settings.md): the theme setting, the
 * sidebar's glass, whether the sidebar is pinned and on which side, and the Spaces, in one JSON
 * file in the platform's config folder. Read once at start; written a
 * moment after a change (debounced), whole, through a temporary file
 * renamed over it. A file that is missing, unreadable or wrong gives the
 * defaults for what it can't say; nothing else is kept.
 */
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { DEFAULT_GLASS, type GlassSettings, parseGlass } from "./glass.ts";
import { parseSavedSpaces, type SavedSpaces } from "./state/saved.ts";
import { type EngineId, isEngineId } from "./state/search.ts";
import {
  type CleanupAfter,
  type ContrastSetting,
  DEFAULT_PREFS,
  type Prefs,
  type LibraryView,
  type MotionSetting,
  type SidebarSide,
  type TabRows,
  type ThemeSetting,
} from "./state/types.ts";
import { PALETTE } from "./palette.ts";
import { TV_ZOOMS } from "./state/tv-zoom.ts";

export interface Settings {
  theme: ThemeSetting;
  glass: GlassSettings;
  /** Pinned beside the page, or hidden (a peek is kept as hidden). */
  sidebar: "pinned" | "hidden";
  /** Your Spaces, the Favorites, Cleaned up and (with Chrome) where each tab was; none before the first change. */
  spaces?: SavedSpaces;
  /** Classic: Tostada off everywhere. */
  classic: boolean;
  /** The search engine; null until one is picked (first run, or the first search asks). */
  search: EngineId | null;
  /** Continue where you left off (Chrome restores the last session's tabs). */
  restore: boolean;
  /** How new Spaces clean up their tabs. */
  cleanup: CleanupAfter;
  /** High contrast in Dark: the desktop's, or kept on or off. */
  contrast: ContrastSetting;
  /** Which side of the window the sidebar is on. */
  sidebarSide: SidebarSide;
  /** The accent, a palette colour's id. */
  accent: string;
  /** Toasti's own pages true black in Dark. */
  trueBlack: boolean;
  /** The sidebar's tab rows, roomy or snug. */
  tabRows: TabRows;
  /** The sidebar slides, or moves at once. */
  motion: MotionSetting;
  /** The extensions pinned to the site controls. */
  pinnedExtensions: string[];
  /** Where new bookmarks go: a Chrome folder's id, or null for other bookmarks. */
  bookmarkFolder: string | null;
  /** The Library as cards or rows. */
  libraryView: LibraryView;
  /** On a TV: how large a page starts, in percent. */
  tvZoom: number;
}

export const DEFAULT_SETTINGS: Settings = {
  theme: "system",
  glass: DEFAULT_GLASS,
  sidebar: "pinned",
  classic: DEFAULT_PREFS.classic,
  search: DEFAULT_PREFS.search,
  restore: DEFAULT_PREFS.restore,
  cleanup: DEFAULT_PREFS.cleanup,
  contrast: DEFAULT_PREFS.contrast,
  sidebarSide: DEFAULT_PREFS.sidebarSide,
  accent: DEFAULT_PREFS.accent,
  trueBlack: DEFAULT_PREFS.trueBlack,
  tabRows: DEFAULT_PREFS.tabRows,
  motion: DEFAULT_PREFS.motion,
  pinnedExtensions: DEFAULT_PREFS.pinnedExtensions,
  bookmarkFolder: DEFAULT_PREFS.bookmarkFolder,
  libraryView: DEFAULT_PREFS.libraryView,
  tvZoom: DEFAULT_PREFS.tvZoom,
};

/** What Settings sets of the settings, as the shell's state holds them. */
export const prefsOf = (settings: Settings): Prefs => ({
  classic: settings.classic,
  search: settings.search,
  restore: settings.restore,
  cleanup: settings.cleanup,
  contrast: settings.contrast,
  sidebarSide: settings.sidebarSide,
  accent: settings.accent,
  trueBlack: settings.trueBlack,
  tabRows: settings.tabRows,
  motion: settings.motion,
  pinnedExtensions: settings.pinnedExtensions,
  bookmarkFolder: settings.bookmarkFolder,
  libraryView: settings.libraryView,
  tvZoom: settings.tvZoom,
});

const CLEANUPS: readonly CleanupAfter[] = ["off", "12h", "1d", "1w"];
const CONTRASTS: readonly ContrastSetting[] = ["system", "high", "standard"];
const SIDES: readonly SidebarSide[] = ["left", "right"];
const ROWS: readonly TabRows[] = ["roomy", "snug"];
const MOTIONS: readonly MotionSetting[] = ["full", "reduced"];
const LIBRARY_VIEWS: readonly LibraryView[] = ["grid", "list"];

/** How long after the last change the file is written. */
export const SAVE_DELAY_MS = 400;

/**
 * The settings file: `$XDG_CONFIG_HOME/toasti/settings.json` on Linux
 * (`~/.config` without it), Application Support on macOS, `%APPDATA%` on
 * Windows. `TOASTI_SETTINGS` names another file (tests, a clean run).
 */
export function settingsPath(
  env: Record<string, string | undefined> = process.env,
  os: string = process.platform,
  home: string = homedir(),
): string {
  if (env.TOASTI_SETTINGS) return env.TOASTI_SETTINGS;
  if (os === "darwin") return join(home, "Library", "Application Support", "Toasti", "settings.json");
  if (os === "win32") return join(env.APPDATA ?? join(home, "AppData", "Roaming"), "Toasti", "settings.json");
  const config = env.XDG_CONFIG_HOME?.startsWith("/") ? env.XDG_CONFIG_HOME : join(home, ".config");
  return join(config, "toasti", "settings.json");
}

/** The settings in a file's text: what is valid of them, the defaults for the rest. */
export function parseSettings(text: string): Settings {
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    return DEFAULT_SETTINGS;
  }
  if (typeof value !== "object" || value === null) return DEFAULT_SETTINGS;
  const read = new Map<string, unknown>(Object.entries(value));
  const theme = read.get("theme");
  const sidebar = read.get("sidebar");
  return {
    theme: theme === "system" || theme === "light" || theme === "dark" ? theme : DEFAULT_SETTINGS.theme,
    glass: parseGlass(read.get("glass")),
    sidebar: sidebar === "pinned" || sidebar === "hidden" ? sidebar : DEFAULT_SETTINGS.sidebar,
    ...withSpaces(parseSavedSpaces(read.get("spaces"))),
    classic: typeof read.get("classic") === "boolean" ? (read.get("classic") as boolean) : DEFAULT_SETTINGS.classic,
    search: isEngineId(read.get("search")) ? (read.get("search") as EngineId) : null,
    restore: typeof read.get("restore") === "boolean" ? (read.get("restore") as boolean) : DEFAULT_SETTINGS.restore,
    cleanup: CLEANUPS.find((value) => value === read.get("cleanup")) ?? DEFAULT_SETTINGS.cleanup,
    contrast: CONTRASTS.find((value) => value === read.get("contrast")) ?? DEFAULT_SETTINGS.contrast,
    sidebarSide: SIDES.find((value) => value === read.get("sidebarSide")) ?? DEFAULT_SETTINGS.sidebarSide,
    accent: PALETTE.find((entry) => entry.id === read.get("accent"))?.id ?? DEFAULT_SETTINGS.accent,
    trueBlack: typeof read.get("trueBlack") === "boolean" ? (read.get("trueBlack") as boolean) : DEFAULT_SETTINGS.trueBlack,
    tabRows: ROWS.find((value) => value === read.get("tabRows")) ?? DEFAULT_SETTINGS.tabRows,
    motion: MOTIONS.find((value) => value === read.get("motion")) ?? DEFAULT_SETTINGS.motion,
    pinnedExtensions: extensionIds(read.get("pinnedExtensions")),
    bookmarkFolder: typeof read.get("bookmarkFolder") === "string" && /^\d+$/.test(read.get("bookmarkFolder") as string) ? (read.get("bookmarkFolder") as string) : null,
    libraryView: LIBRARY_VIEWS.find((value) => value === read.get("libraryView")) ?? DEFAULT_SETTINGS.libraryView,
    tvZoom: TV_ZOOMS.find((value) => value === read.get("tvZoom")) ?? DEFAULT_SETTINGS.tvZoom,
  };
}

/** Chrome's extension ids (32 letters a–p), each once. */
function extensionIds(value: unknown): string[] {
  if (!Array.isArray(value)) return DEFAULT_SETTINGS.pinnedExtensions;
  return [...new Set(value.filter((id): id is string => typeof id === "string" && /^[a-p]{32}$/.test(id)))];
}

const withSpaces = (spaces: SavedSpaces | undefined): { spaces?: SavedSpaces } => (spaces ? { spaces } : {});

export function serializeSettings(settings: Settings): string {
  return `${JSON.stringify({ version: 1, ...settings }, null, 2)}\n`;
}

/** The settings at `path`, or the defaults when there are none to read. */
export function loadSettings(path: string = settingsPath()): Settings {
  try {
    return parseSettings(readFileSync(path, "utf8"));
  } catch {
    return DEFAULT_SETTINGS;
  }
}

/** First run: no settings file yet (one that can't be read or parsed still counts as there). */
export function isFirstRun(path: string = settingsPath()): boolean {
  return !existsSync(path);
}

/** Write the settings at once; false (and a line on stderr) when it can't. */
export function writeSettings(settings: Settings, path: string = settingsPath()): boolean {
  try {
    mkdirSync(dirname(path), { recursive: true });
    const temporary = `${path}.${process.pid}.tmp`;
    writeFileSync(temporary, serializeSettings(settings));
    renameSync(temporary, path);
    return true;
  } catch (error) {
    console.error(`toasti: settings not saved to ${path}: ${error instanceof Error ? error.message : error}`);
    return false;
  }
}

export interface Saver {
  /** Keep these, a moment from now (a later call in the meantime wins). */
  save(settings: Settings): void;
  /** Write what waits now (at exit). */
  flush(): void;
}

/**
 * A debounced writer: the last settings given are written `delay` ms after
 * the last change, and never when they equal what was last written.
 */
export function settingsSaver(
  write: (settings: Settings) => void,
  /** What the file holds now; null when there is no file, so the first save writes one. */
  last: Settings | null,
  delay = SAVE_DELAY_MS,
  timers: { set: typeof setTimeout; clear: typeof clearTimeout } = { set: setTimeout, clear: clearTimeout },
): Saver {
  let written = last === null ? "" : serializeSettings(last);
  let pending: Settings | null = null;
  let timer: ReturnType<typeof setTimeout> | null = null;
  const flush = (): void => {
    if (timer !== null) timers.clear(timer);
    timer = null;
    if (pending === null) return;
    const text = serializeSettings(pending);
    const settings = pending;
    pending = null;
    if (text === written) return;
    written = text;
    write(settings);
  };
  return {
    save(settings) {
      pending = settings;
      if (timer !== null) timers.clear(timer);
      timer = timers.set(flush, delay);
    },
    flush,
  };
}
