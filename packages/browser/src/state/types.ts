/** The shell's state: Spaces of tabs, the pins, and what is open over the page. */
import type { EngineTab } from "../bridge/protocol.ts";
import type { GlassSettings } from "../glass.ts";

export interface Tab {
  id: string;
  title: string;
  url: string;
  /** The stand-in favicon: a letter on a color. */
  color: string;
  letter: string;
  /** What Chrome says, when it is the engine. */
  loading?: boolean;
  canGoBack?: boolean;
  canGoForward?: boolean;
}

export interface Pin {
  id: string;
  title: string;
  url: string;
  color: string;
  letter: string;
}

/** A Space's dot takes a theme color by name. */
export type SpaceColor = "accent" | "web" | "ume" | "broth";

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
}

/** Light or dark: the desktop's (`system`), or one kept whatever it says. */
export type ThemeSetting = "system" | "light" | "dark";

/**
 * Where the sidebar is: beside the page (`pinned`), out of the way
 * (`hidden`: the page takes the window), or floating over the page while
 * the pointer is on it (`peek`, from the window's left edge while hidden).
 */
export type SidebarMode = "pinned" | "hidden" | "peek";

export interface BrowserState {
  spaces: Space[];
  space: string;
  pins: Pin[];
  /** The command bar, when open. */
  command: CommandState | null;
  /** The address field takes typing instead of showing the address. */
  editingAddress: boolean;
  nextId: number;
  /** Chrome owns the tabs: the shell asks it, and shows what it reports. */
  engine: boolean;
  sidebar: SidebarMode;
  theme: ThemeSetting;
  /** The sidebar's glass, as the person sets it (`glass.ts`). */
  glass: GlassSettings;
  /** The "Sidebar glass" panel is open. */
  customize: boolean;
}

export type Action =
  | { type: "activate"; tab: string }
  | { type: "close"; tab: string }
  | { type: "cycle"; by: 1 | -1 }
  | { type: "go"; text: string; newTab: boolean }
  | { type: "openPin"; pin: string }
  | { type: "switchSpace"; space: string }
  | { type: "openCommand"; newTab: boolean }
  | { type: "closeCommand" }
  | { type: "query"; text: string }
  | { type: "select"; by: number; count: number }
  | { type: "editAddress"; editing: boolean }
  | { type: "back" | "forward" | "reload" | "stop" }
  | { type: "engineTabs"; tabs: EngineTab[] }
  /** Hide the sidebar, or pin it back (from hidden or floating). */
  | { type: "toggleSidebar" }
  /** The pointer reached the window's left edge (`open`), or left the floating sidebar. */
  | { type: "peekSidebar"; open: boolean }
  | { type: "setTheme"; theme: ThemeSetting }
  /** Change some of the glass; a new tint takes its own default opacity. */
  | { type: "setGlass"; glass: Partial<GlassSettings> }
  | { type: "resetGlass" }
  /** Open or close the "Sidebar glass" panel. */
  | { type: "customize"; open: boolean };
