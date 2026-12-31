/** The shell's state: Spaces of tabs, the pins, and what is open over the page. */
// conventions: >300 lines — the state and every action on it; split when next touched
import type { EngineTab, Security, SiteSetting, TabPane, ZoomHow } from "../bridge/protocol.ts";
import type { GlassSettings } from "../glass.ts";
import type { Imported } from "../import/types.ts";
import type { ImportPicks, ImportRecord, ImportWaiting } from "./import.ts";
import type { InternalPage } from "./internal.ts";
import type { SplitLayout } from "./split.ts";
import type { BookmarkTree } from "./bookmarks.ts";
import type { ExtensionNews, ExtensionsState } from "./extensions.ts";
import type { LibraryAction } from "./library.ts";
import type { PrintAction } from "./print.ts";
import type { ReadingEntry } from "./reading-list.ts";
import type { EngineId } from "./search.ts";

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
  /** It plays sound now (Chrome's tabs); the row shows a speaker. */
  audible?: boolean;
  /** Its sound is muted (Chrome's tabs); the row shows a crossed speaker. */
  muted?: boolean;
  /** The page's zoom in percent, when it isn't 100 (Chrome's tabs): the address shows it (`zoomBadge`). */
  zoom?: number;
  /** How the page reached the person (Chrome's tabs): the address's lock (`state/site.ts`). */
  security?: Security;
  /** Asleep (Chrome's tabs): discarded to save memory, or frozen while hidden. */
  sleep?: "frozen" | "discarded";
  /** Shown beside the page (`pane`) or over it (`glance`) in an embed of its own (Chrome's tabs; `state/panes.ts`). */
  pane?: TabPane;
  /** The developer tools for this tab (`Tab.id`), in a tab of their own (macOS). */
  inspects?: string;
  canGoBack?: boolean;
  canGoForward?: boolean;
  /** Pinned in its Space: above Today, never cleaned up. */
  pinned?: boolean;
  /** A pinned tab's own name, shown in place of the page's title. */
  name?: string;
  /** A pinned tab's page: where "Back to the pinned page" goes. */
  home?: string;
  /** The Favorite (`Pin.id`) whose own tab it is in its Space, wherever it goes (`state/favorites.ts`). */
  favorite?: string;
  /** The folder it is in (its Space's), if any. */
  folder?: string;
  /** When it was last shown (ms since the epoch), for cleaning up idle tabs. */
  lastActive?: number;
}

/** A Favorite: shared by every Space, the tiles under the address. */
export interface Pin {
  id: string;
  title: string;
  url: string;
  favicon?: string;
}

/** A Space's colour: a palette colour's id (`palette.ts`), or a custom `#RRGGBB`. */
export type SpaceColor = string;

/** The icon a Space wears: one of Phosphor's (`space-icons.ts`). */
export type { SpaceIcon } from "./space-icons.ts";
import type { SpaceIcon } from "./space-icons.ts";

/** When a Space cleans up idle tabs: never (the default), or after that long unseen. */
export type CleanupAfter = "off" | "12h" | "1d" | "1w";

/** A simple folder: one level, in one Space. */
export interface Folder {
  id: string;
  name: string;
  open: boolean;
  /** A glyph inside the folder silhouette. Absent for a plain folder. */
  icon?: SpaceIcon;
}

/** Missing values keep following the browser settings independently. */
export interface SpaceAppearance {
  accent?: string;
  glass?: GlassSettings;
}

export interface Space extends SpaceAppearance {
  id: string;
  name: string;
  color: SpaceColor;
  /** Its icon, bare, in its colour where it shows (`shell/parts.tsx`, `SpaceMark`). */
  icon: SpaceIcon;
  /** Its tabs in the sidebar's order: pinned ones, those in folders and Today's. */
  tabs: Tab[];
  folders: Folder[];
  /** The tab shown; null when the Space has none. */
  active: string | null;
  cleanup: CleanupAfter;
  /** An agent's Space: after the divider, unnumbered, in Blueberry (`agent-spaces.ts`). */
  agent?: boolean;
  /** Its split's layout, while it shows panes (`state/split.ts`, `splitOf`). */
  split?: SplitLayout;
}

/** A tab that was cleaned up (or whose Space was deleted): reopened from the command bar. */
export interface CleanedTab {
  id: string;
  title: string;
  url: string;
  favicon?: string;
  /** The Space it was in; gone, it reopens in the current one. */
  space: string;
  /** When it was cleaned up, ms since the epoch. */
  at: number;
}

/** The Space being made or edited in the sheet. */
export interface SpaceDraft extends SpaceAppearance {
  /** The Space edited; null for a new one. */
  space: string | null;
  name: string;
  color: SpaceColor;
  /** The icon picked; null until one is, while the name suggests it (`guessSpaceIcon`). */
  icon: SpaceIcon | null;
  cleanup: CleanupAfter;
  /** Tabs a new Space takes with it ("New Space with these"). */
  tabs: string[];
}

/** What floats over the sidebar: the Spaces list, a tab's menu, or the Space sheet. */
export type Overlay =
  | { kind: "spaces" }
  | { kind: "tabMenu"; tab: string; x: number; y: number; moving: boolean; /** Its "Split with ›" list instead. */ splitting?: boolean; /** Its "Move to folder ›" list instead. */ folders?: boolean }
  | { kind: "pinMenu"; pin: string; x: number; y: number }
  | { kind: "folderIcon"; folder: string }
  | { kind: "folderMenu"; folder: string; x: number; y: number }
  /** The current Space and the Library both open menus from the sidebar footer. */
  | { kind: "spaceMenu"; x: number; y: number }
  | { kind: "libraryMenu"; x: number; y: number }
  /** The menus of the sidebar's empty places and of the address (right clicks). */
  | { kind: "sidebarMenu"; x: number; y: number }
  | { kind: "addressMenu"; x: number; y: number }
  /** The site controls, under the address's button (`shell/SiteControls.tsx`). */
  | { kind: "siteControls"; x: number; y: number }
  /** Renaming a pinned tab or a folder: the name being typed. */
  | { kind: "rename"; what: "tab" | "folder"; id: string; text: string; x: number; y: number }
  | { kind: "sheet"; draft: SpaceDraft }
  | { kind: "confirmDelete"; space: string }
  /** "Bring your things along": importing from another browser (`shell/ImportSheet.tsx`). */
  | { kind: "import" }
  /** The Library's (`shell/LibraryMenus.tsx`): where ❖D put the page; a bookmark's or folder's menu, or its Move to. */
  | { kind: "bookmarked"; url: string }
  | { kind: "bookmarkMenu"; id: string; x: number; y: number; step: "menu" | "move" | "rename" }
  /** A page's menu in the Library's Read later. */
  | { kind: "readingMenu"; url: string; x: number; y: number }
  /** An extension's menu (`shell/ExtensionMenus.tsx`): its button's in the sidebar, its more, its site access, its details, or Remove's question. */
  | { kind: "extensionMenu"; id: string; x: number; y: number; step: "button" | "more" | "access" | "details" | "remove" }
  /** An extension the person added, or one that couldn't be (`shell/ExtensionAdded.tsx`). */
  | { kind: "extensionAdded"; news: Exclude<ExtensionNews, { kind: "updated" }> };

/** A tab being dragged: where it would land. */
export interface DragState {
  tab: string;
  /** A Space, folder, position in the list (before that index), or page (split view). */
  over: { space: string } | { folder: string } | { index: number } | { split: true } | null;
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
  /**
   * What it lists: places, tabs and actions (`go`), the Spaces to move the
   * shown tab or the selection to (`move`, ⌃⇧M), or the cleaned up tabs
   * (`cleaned`).
   */
  mode: "go" | "move" | "cleaned" | "split";
  /** Pages from history matching the query, as Chrome answered (`historyHits`). */
  history?: HistoryHit[];
}

/** A page from history, as the command bar lists it. */
export interface HistoryHit {
  url: string;
  title: string;
  time: number;
}

/** What Settings sets, kept in the settings file (`settings.ts`). */
export interface Prefs {
  /** Classic: Tostada off everywhere (Settings › Appearance). */
  classic: boolean;
  /** The engine typed words go to; null until one is picked (the first search asks). */
  search: EngineId | null;
  /** Continue where you left off (Chrome's session), or start with a new tab. */
  restore: boolean;
  /** How a new Space cleans up its tabs, until its sheet says otherwise. */
  cleanup: CleanupAfter;
  /** High contrast in Dark: the desktop's (`system`), or kept on or off. */
  contrast: ContrastSetting;
  /** Which side of the window the sidebar is on (Settings › Appearance, the command bar). */
  sidebarSide: SidebarSide;
  /** How wide the person dragged the sidebar, px; null is automatic (`state/sidebar-width.ts`). */
  sidebarWidth: number | null;
  /** The accent: one of the palette's colours (`palette.ts`), neutral Pepper by default. */
  accent: string;
  /** The sidebar's tab rows: roomy (34 px) or snug (28 px). */
  tabRows: TabRows;
  /** Motion: the sidebar slides where the host can, or moves at once (`reduced`). */
  motion: MotionSetting;
  /** The extensions with a button in the sidebar (Chrome's ids), in their order there. */
  pinnedExtensions: string[];
  /** The folder ❖D puts new bookmarks in (Chrome's id); null, or a folder that has gone: other bookmarks. */
  bookmarkFolder: string | null;
  /** The Library shows bookmarks as cards (`grid`) or rows (`list`). */
  libraryView: LibraryView;
}

export type LibraryView = "grid" | "list";

export type TabRows = "snug" | "roomy" | "large";

export type MotionSetting = "full" | "reduced";

/** The window's side the sidebar sits on, pinned or floating out. */
export type SidebarSide = "left" | "right";

/** High contrast: the desktop's (`system`, the portal's `contrast`), or one kept whatever it says. */
export type ContrastSetting = "system" | "high" | "standard";

export const DEFAULT_PREFS: Prefs = {
  classic: false,
  search: null,
  restore: true,
  cleanup: "off",
  contrast: "system",
  sidebarSide: "left",
  sidebarWidth: null,
  accent: "pepper",
  tabRows: "roomy",
  motion: "full",
  pinnedExtensions: [],
  bookmarkFolder: null,
  libraryView: "grid",
};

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
  customize: boolean | { space: string };
  /** Zen mode: only the page, the address at the top edge (`shell/Zen.tsx`); Escape leaves. */
  zen?: boolean;
  /** Tabs cleaned up, newest first. */
  cleaned: CleanedTab[];
  /** Tabs selected with ⇧ or ❖ click, in this Space. */
  selected: string[];
  overlay: Overlay | null;
  /** The extension whose popup is open over the page (macOS). */
  extensionPopup: string | null;
  drag: DragState | null;
  /** What Settings sets that the shell's state reads (`docs/settings.md`). */
  prefs: Prefs;
  /** A search waiting for its engine to be picked (none was, at first run): what to search, and where. */
  askEngine: { query: string; newTab: boolean; search?: boolean } | null;
  /** First run's welcome is up (no settings file at start). */
  welcome: boolean;
  /**
   * Chrome's shown tab as it last reported it: the shell follows Chrome to
   * another tab only when this changes, so one of its own pages (a new tab,
   * Settings) or an empty Space stays shown while Chrome reports.
   */
  engineShown?: string | null;
  /**
   * The shell's tab Chrome should show instead of the one it shows: set when
   * a tab a page in an agent's tab opened (and Chrome brought in front) goes
   * to the agent's Space, so the person stays in theirs until Chrome shows
   * their tab again (`agent-spaces.ts`, `engine-tabs.ts`).
   */
  engineWant?: string | null;
  /**
   * At start, the tab of the shown Space the shell asked Chrome to show
   * (`engine-tabs.ts`), or `START_NEW_TAB` for a new tab when that Space has
   * none of Chrome's: the shell stays in its saved Space until Chrome does.
   */
  engineStart?: string | null;
  /** What the last import added, for its one undo (`state/import.ts`); kept for this run only. */
  lastImport?: ImportRecord | null;
  /** Tabs Chrome is opening for an import, placed in their Spaces as Chrome reports them. */
  importWaiting?: ImportWaiting[];
  /**
   * The page the keys were last sent to (`focusPane`): the page area gives its embed the
   * keyboard each time `n` changes (mirin's `EmbedHandle.focus`), and Chrome then reports
   * that window `focused`.
   */
  paneFocus?: { tab: string; n: number };
  /** A Settings section asked for (`openPage` with `section`), again each time `n` grows. */
  settingsAt?: { section: string; n: number };
  /** The Library's part asked for (`openPage` with `section`: "readLater"), again each time `n` grows. */
  libraryAt?: { section: string; n: number };
  /** Tabs whose copies Chrome is making (`duplicateTab`): each copy goes beside its original. */
  duplicating?: string[];
  /** The Favorite opened last, until Chrome reports its tab. */
  favoriteOpening?: string;
  /** Chrome's bookmarks, once it sends them (`state/library.ts`). */
  bookmarks?: BookmarkTree;
  /** Chrome's extensions and developer mode, once it sends them. */
  extensions?: ExtensionsState;
  /** Chrome's reading list ("Read later"), once it sends it (`state/reading-list.ts`). */
  readingList?: ReadingEntry[];
  /** Splits restored from the session whose panes Chrome hasn't shown yet (`state/panes.ts`, `refitSplits`). */
  splitsWaiting?: WaitingSplit[];
}

/** A Space's split from the session, its pages the restored tabs' ids, until they are panes. */
export interface WaitingSplit {
  space: string;
  layout: SplitLayout;
}

/** Where a tab Chrome restores goes back to (`state/session.ts`): its Space, pin and folder. */
export interface Place {
  space: string;
  pinned?: boolean;
  /** A pinned tab's name and page (`Tab.name`, `Tab.home`). */
  name?: string;
  home?: string;
  /** The Favorite whose own tab it is (`Tab.favorite`). */
  favorite?: string;
  folder?: string;
  /** When it was last shown, so cleaning up counts across runs. */
  seen?: number;
}

export type Action =
  | FindAction
  | LibraryAction
  | PrintAction
  | { type: "activate"; tab: string }
  /** ❖1–❖8: the Space's tab at that place (0-based); ❖9 its last. */
  | { type: "activateAt"; index: number }
  /** ⌃1–⌃9: the Space at that place among yours (agents' aren't numbered). */
  | { type: "switchSpaceAt"; index: number }
  /** The next or previous Space (a swipe on the sidebar). */
  | { type: "cycleSpace"; by: 1 | -1 }
  | { type: "openSpaces" }
  | { type: "openTabMenu"; tab: string; x: number; y: number }
  | { type: "openPinMenu"; pin: string; x: number; y: number }
  /** The tab menu's "Move to ›" list. */
  | { type: "tabMenuMove" }
  /** The tab menu shows its "Split with ›" list. */
  | { type: "tabMenuSplit" }
  /** The tab menu's "Move to folder ›": its Space's folders, in the menu's place. */
  | { type: "tabMenuFolder" }
  /** The tab menu's submenu closes, back to the menu. */
  | { type: "tabMenuBack" }
  | { type: "closeOverlay" }
  /** The import sheet; `importApply` brings what was read in, `undoImport` takes it all back. */
  | { type: "openImport" }
  | { type: "importApply"; data: Imported; picks: ImportPicks; request?: number }
  /** Chrome's answer to an import: how many of its bookmarks, or pages of history, it has now. */
  | { type: "importKept"; request: number; what: "bookmarks" | "history"; kept: number }
  | { type: "undoImport" }
  /** History's answer for the command bar's `query`. */
  | { type: "historyHits"; query: string; hits: HistoryHit[] }
  /** Open the sheet for a new Space (with these tabs), or to edit one. */
  | { type: "newSpace"; tabs?: string[] }
  | { type: "editSpace"; space: string }
  | { type: "draft"; change: Partial<SpaceDraft> }
  | { type: "saveSpace" }
  /** Ask, then delete: its tabs go to Cleaned up. */
  | { type: "askDeleteSpace"; space: string }
  | { type: "deleteSpace"; space: string }
  /** Move tabs to a Space (at the top of its Today), or to a place in their own. */
  | { type: "moveTabs"; tabs: string[]; space: string }
  | { type: "reorderTab"; tab: string; index: number }
  | { type: "pinTab"; tab: string; pinned: boolean }
  | { type: "newFolder"; tabs: string[] }
  /** Tabs into a folder of their Space, last in it (`state/spaces.ts`, `moveToFolder`). */
  | { type: "moveToFolder"; tabs: string[]; folder: string }
  | { type: "editFolderIcon"; folder: string }
  | { type: "setFolderIcon"; folder: string; icon: SpaceIcon | null }
  | { type: "toggleFolder"; folder: string }
  | { type: "leaveFolder"; tab: string }
  | { type: "deleteFolder"; folder: string }
  | { type: "openFolderMenu"; folder: string; x: number; y: number }
  | { type: "openMenu"; menu: "spaceMenu" | "libraryMenu" | "siteControls" | "sidebarMenu" | "addressMenu"; x: number; y: number }
  /** Name a pinned tab or a folder: open the field, type, save. An empty name gives a tab its page's title back. */
  | { type: "startRename"; what: "tab" | "folder"; id: string; x: number; y: number }
  | { type: "renameText"; text: string }
  | { type: "saveRename" }
  /** A pinned tab that went elsewhere: back to its page, or keep this page as its page. */
  | { type: "backToPinned"; tab: string }
  | { type: "pinHere"; tab: string }
  /** ⇧ click adds the range, ❖ click toggles one; a plain click clears it (by activating). */
  | { type: "selectTab"; tab: string; how: "toggle" | "range" }
  | { type: "dragTab"; drag: DragState | null }
  | { type: "dropTab" }
  /** Clean up idle tabs in the Spaces that do, as of `now`. */
  | { type: "sweep"; now: number }
  | { type: "restoreCleaned"; id: string }
  /** Add a tab's page to the Favorites (shared by every Space), or take one away. */
  | { type: "favorite"; tab: string }
  | { type: "unfavorite"; pin: string }
  /** `at`: when, for Cleaned up (now if left out). */
  | { type: "close"; tab: string; at?: number }
  /** Mute a tab's sound, or unmute it (Chrome's tabs). */
  | { type: "mute"; tab: string; muted: boolean }
  /** Mute every tab playing sound, or unmute every muted one. */
  | { type: "muteAll"; muted: boolean }
  /** Zoom a tab (the shown one when left out) in, out, back to 100 %, or to `percent` (Chrome's tabs). */
  | { type: "zoom"; tab?: string; how: ZoomHow; percent?: number }
  /** Put tabs to sleep: Chrome discards them, and they load again when shown (never the shown tab). */
  | { type: "sleepTabs"; tabs: string[] }
  /** Open a copy of a tab beside it, with its history. */
  | { type: "duplicateTab"; tab: string }
  /** DevTools for `tab`, docked in its page (Chrome draws it; docs/bridge.md, "Developer tools"). */
  | { type: "devtools"; tab: string }
  /** Ask Chrome for a tab's site: its connection, permissions and data (`state/site.ts`). */
  | { type: "askSite"; tab: string }
  /** Set what a tab's site may do; `default` drops the site's own rule. */
  | { type: "setSitePermission"; tab: string; kind: string; setting: SiteSetting | "default" }
  /** Clear the cookies and site data of a tab's site. */
  | { type: "clearSite"; tab: string }
  /** Split view and Glance (`state/panes.ts`, docs/bridge.md). */
  | { type: "splitWith"; tab: string }
  | { type: "unsplit"; tabs: string[] }
  /** Split view's layout (`state/split.ts`): pages are `MAIN` (the page area's tab) or a pane's tab. */
  | { type: "swapPages"; a: string; b: string }
  | { type: "resizeSplit"; path: number[]; index: number; by: number }
  | { type: "wholePage"; page: string | null }
  /** Layouts kept with the session, waiting for Chrome to show their panes (`restoredSplits`). */
  | { type: "restoreSplits"; splits: WaitingSplit[] }
  | { type: "glance"; url: string; from?: string }
  | { type: "keepGlance"; tab: string }
  | { type: "glanceToPane"; tab: string }
  /** Give the keys to a page shown at once: `tab`, or the next (`by: 1`) or previous one (`paneToFocus`). */
  | { type: "focusPane"; tab?: string; by?: 1 | -1 }
  /** A person's tab an agent closed (`close_tab`, `closedEntry`): to Cleaned up, like the person's own close, and nothing else. */
  | { type: "rememberClosed"; entry: CleanedTab }
  | { type: "cycle"; by: 1 | -1 }
  /** Typed words or an address; `search`: searched whatever they look like (a menu's "Search … for"). */
  | { type: "go"; text: string; newTab: boolean; search?: boolean }
  | { type: "openPin"; pin: string }
  | { type: "switchSpace"; space: string }
  /** A link's menu, "Open in Space": a tab behind, in `space` (Chrome opens it; the shell places it as it reports it). */
  | { type: "openInSpace"; url: string; space: string }
  /** `query`: what was typed on the new tab page before the bar opened. */
  | { type: "openCommand"; newTab: boolean; address?: boolean; mode?: "go" | "move" | "cleaned" | "split"; query?: string }
  /** ❖T, the + row: the new tab page, with the command bar over it until something is typed. */
  | { type: "newTab" }
  /** One of Toasti's own pages (`state/internal.ts`): shown if open in this Space, else opened. */
  | { type: "extensionPopup"; id: string | null }
  | { type: "openPage"; page: InternalPage; /** Settings' section to show ("sites"). */ section?: string }
  /** Change some of Settings' preferences. */
  | { type: "setPrefs"; prefs: Partial<Prefs> }
  /** The search engine picked when a search asked for one: it is kept, and the search goes. */
  | { type: "pickEngine"; engine: EngineId }
  | { type: "cancelEngine" }
  /** First run is over (finished or skipped). */
  | { type: "welcomed" }
  | { type: "closeCommand" }
  | { type: "query"; text: string }
  | { type: "select"; by: number; count: number }
  | { type: "back" | "forward" | "reload" | "stop" }
  /**
   * Chrome's tabs, seen `at`; `homes` places tabs the shell hasn't seen
   * (restored ones) in their Spaces, with their pin, folder and when they
   * were last seen (`state/session.ts`).
   */
  | { type: "engineTabs"; tabs: EngineTab[]; homes?: Record<string, string | Place>; at?: number; start?: boolean }
  /** A tab an agent opened goes to the agent's own Space (`agent-spaces.ts`). */
  | { type: "agentTab"; tab: string; agent: string }
  /** Take over: the agent's Space becomes one of the person's, and they go to it. */
  | { type: "takeOverAgentSpace"; agent: string }
  /** Hide the sidebar, or pin it back (from hidden or floating). */
  | { type: "toggleSidebar" }
  /** The pointer reached the window's left edge or came onto the floating sidebar (`open`), or left it; Escape puts it away. */
  | { type: "peekSidebar"; open: boolean }
  | { type: "setTheme"; theme: ThemeSetting }
  /** Change some of the glass; a new tint takes its own default opacity. */
  | { type: "setGlass"; glass: Partial<GlassSettings>; space?: string }
  | { type: "resetGlass"; space?: string }
  /** A theme by its id (`themes.ts`), or `auto`. */
  | { type: "wearTheme"; theme: string; space?: string }
  /** Open or close the "Sidebar glass" panel. */
  | { type: "customize"; open: boolean; scope?: "space" }
  /** Into Zen mode or out of it. */
  | { type: "zen"; on: boolean };

/** An action and when it happened (ms since the epoch): the shown tab's `lastActive` takes it. */
export type Stamped = Action & { at?: number };
