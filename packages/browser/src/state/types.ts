/** The shell's state: Spaces of tabs, the pins, and what is open over the page. */
import type { EngineTab } from "../bridge/protocol.ts";
import type { GlassSettings } from "../glass.ts";

export interface Tab {
  id: string;
  title: string;
  url: string;
  /**
   * The page's favicon: Chrome's image as a `data:` URL, or one of the
   * stub's marks (`mark:<name>`); none draws the globe.
   */
  favicon?: string;
  /** What Chrome says, when it is the engine. */
  loading?: boolean;
  /** How far the page has loaded, 0 to 1, while `loading`. */
  progress?: number;
  /** Why the page's renderer is gone ("crashed", "oom", "killed"); empty or missing while it runs. */
  crashed?: string;
  canGoBack?: boolean;
  canGoForward?: boolean;
}

export interface Pin {
  id: string;
  title: string;
  url: string;
  favicon?: string;
}

/** A Space's colour: a palette colour's id (`palette.ts`), or a custom `#RRGGBB`. */
export type SpaceColor = string;

export interface Space {
  id: string;
  name: string;
  color: SpaceColor;
  tabs: Tab[];
  /** The tab shown; null when the Space has none. */
  active: string | null;
}

export interface CommandState {
  query: string;
  selected: number;
  /** Opened for a new tab: going somewhere opens one instead of navigating. */
  newTab: boolean;
  /**
   * Opened on the address (the sidebar's address, ❖L): the query starts as
   * the current tab's address, all selected, and going somewhere navigates
   * that tab.
   */
  address: boolean;
}

/** Light or dark: the desktop's (`system`), or one kept whatever it says. */
export type ThemeSetting = "system" | "light" | "dark";

/**
 * Where the sidebar is: beside the page (`pinned`), out of the way
 * (`hidden`: the page takes the window), or floating over the page while
 * the pointer is on it (`peek`, from the window's left edge while hidden).
 * A floating sidebar stays while the pointer is on it or something opened
 * from it is up (the command bar, the glass panel), and goes once neither
 * holds it (`reduce.ts`, `settlePeek`), or on Escape.
 */
export type SidebarMode = "pinned" | "hidden" | "peek";

/** The find bar (❖F), on the tab it was opened on. */
export interface FindState {
  tab: string;
  query: string;
  /** Chrome's count, and the active match (1-based; 0 for none). */
  matches: number;
  active: number;
  /** Chrome's count is final (it counts in steps on a long page). */
  done: boolean;
  /** Bumped by ❖F while open, so the field takes the keys again. */
  focus: number;
}

export type FindAction =
  | { type: "openFind" }
  | { type: "closeFind" }
  | { type: "findQuery"; text: string }
  /** The next match (1) or the previous (-1). */
  | { type: "findStep"; by: 1 | -1 }
  /** Chrome's answer for the shell's tab `tab`. */
  | { type: "findResult"; tab: string; matches: number; active: number; final: boolean };

export interface BrowserState {
  spaces: Space[];
  space: string;
  pins: Pin[];
  /** The command bar, when open. */
  command: CommandState | null;
  /** The find bar, when open. */
  find: FindState | null;
  nextId: number;
  /** Chrome owns the tabs: the shell asks it, and shows what it reports. */
  engine: boolean;
  sidebar: SidebarMode;
  /** The pointer is on the floating sidebar (its layer's hover). */
  sidebarHovered: boolean;
  theme: ThemeSetting;
  /** The sidebar's glass, as the person sets it (`glass.ts`). */
  glass: GlassSettings;
  /** The "Sidebar glass" panel is open. */
  customize: boolean;
}

export type Action =
  | FindAction
  | { type: "activate"; tab: string }
  | { type: "close"; tab: string }
  | { type: "cycle"; by: 1 | -1 }
  | { type: "go"; text: string; newTab: boolean }
  | { type: "openPin"; pin: string }
  | { type: "switchSpace"; space: string }
  | { type: "openCommand"; newTab: boolean; address?: boolean }
  | { type: "closeCommand" }
  | { type: "query"; text: string }
  | { type: "select"; by: number; count: number }
  | { type: "back" | "forward" | "reload" | "stop" }
  /** Chrome's tabs; `homes` places tabs the shell hasn't seen (restored ones) in their Spaces. */
  | { type: "engineTabs"; tabs: EngineTab[]; homes?: Record<string, string> }
  /** Hide the sidebar, or pin it back (from hidden or floating). */
  | { type: "toggleSidebar" }
  /** The pointer reached the window's left edge or came onto the floating sidebar (`open`), or left it; Escape puts it away. */
  | { type: "peekSidebar"; open: boolean }
  | { type: "setTheme"; theme: ThemeSetting }
  /** Change some of the glass; a new tint takes its own default opacity. */
  | { type: "setGlass"; glass: Partial<GlassSettings> }
  | { type: "resetGlass" }
  /** Open or close the "Sidebar glass" panel. */
  | { type: "customize"; open: boolean };
