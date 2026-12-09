/** The shell's state: Spaces of tabs, the pins, and what is open over the page. */
import type { EngineTab } from "../bridge/protocol.ts";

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
  | { type: "engineTabs"; tabs: EngineTab[] };
