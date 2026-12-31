/**
 * The bridge protocol, version 1 (docs/bridge.md): JSON lines between the
 * shell and Chrome's browser layer over a Unix stream socket the shell
 * listens on. Chrome's side is chromium/ui-bridge/dashi_bridge_messages.cc.
 */
// conventions: >300 lines — every message and its parser, one table; split when next touched
import { type BookmarkItem, type BookmarkTree, parseBookmarks } from "../state/bookmarks.ts";
import { parseReadingList, type ReadingEntry } from "../state/reading-list.ts";
import { type PasskeyRequest, parsePasskey } from "../state/passkeys.ts";
import type { SiteEntry } from "../state/chrome-settings.ts";
import { parseSites } from "../state/chrome-settings.ts";
import {
  type PrinterInfo,
  type PrinterOptions,
  type Printed,
  type PrintJob,
  type PrintLayout,
  type PrintPreview,
  parsePrinted,
  parsePrinterOptions,
  parsePrinters,
  parsePrintPreview,
} from "../state/print.ts";
import {
  type ExtensionInfo,
  type ExtensionInstallRequest,
  type ExtensionNews,
  parseExtensionInstall,
  parseExtensions,
  type SiteAccess,
} from "../state/extensions.ts";
import type { HistoryPage } from "../import/types.ts";

export const BRIDGE_VERSION = 1;

/** A tab as Chrome reports it. */
export interface EngineTab {
  id: number;
  window: number;
  title: string;
  url: string;
  loading: boolean;
  back: boolean;
  forward: boolean;
  /** Its window's active tab: the one the page area shows. */
  active: boolean;
  /** The page's favicon as a `data:image/png` URL, or empty for none (draw the globe). */
  favicon: string;
  /** How far the page has loaded, 0 to 1; meaningful while `loading`. */
  progress: number;
  /** Why the page's renderer is gone, or empty while it runs. */
  crashed: CrashReason;
  /** Its page's DevTools target id (CDP's `targetId`), or empty from a Chrome before it. */
  target: string;
  /** It plays sound now (false from a Chrome before sound). */
  audible: boolean;
  /** Its sound is muted. */
  muted: boolean;
  /** The page's zoom in percent when it isn't 100 (Chrome keeps it per site); missing at 100. */
  zoom?: number;
  /** How the page reached the person; missing from a Chrome before it. */
  security?: Security;
  /** Asleep to save memory (`discarded`: it loads again when shown) or power (`frozen`); missing while awake. */
  sleep?: Exclude<Sleep, "">;
  /** Shown in a window of its own beside the main one (`pane`) or over it (`glance`); missing in the main window. */
  pane?: TabPane;
  /** The developer tools, in a tab of their own (macOS): the tab they are for. */
  inspects?: number;
}

/** A window the shell shows in an embed of its own (docs/bridge.md, "Split view and Glance"). */
export interface EngineWindow {
  id: number;
  role: "main" | "pane" | "glance";
  /** The socket its embed connects to; empty before Chrome has made the window. */
  socket: string;
  /** Chrome's last active window: the one with the keys. */
  focused: boolean;
}

/** Where a pane's or a glance's tab is shown: its window's role, socket and focus. */
export interface TabPane {
  role: "pane" | "glance";
  socket: string;
  focused: boolean;
}

/** Each tab with its window's pane, when that window isn't the main one. */
export function withPanes(tabs: EngineTab[], windows: readonly EngineWindow[]): EngineTab[] {
  const byId = new Map(windows.map((window) => [window.id, window]));
  return tabs.map((tab) => {
    const window = byId.get(tab.window);
    if (!window || window.role === "main") return tab;
    return { ...tab, pane: { role: window.role, socket: window.socket, focused: window.focused } };
  });
}

function parseWindow(value: unknown): EngineWindow | null {
  if (!isRecord(value) || typeof value.id !== "number") return null;
  const role = value.role === "pane" || value.role === "glance" ? value.role : "main";
  return { id: value.id, role, socket: typeof value.socket === "string" ? value.socket : "", focused: value.focused === true };
}

/**
 * How a page reached the person: HTTPS that checks out (`secure`), plain HTTP or HTTPS that doesn't
 * (`insecure`), a certificate error or Safe Browsing's warning (`dangerous`), or no connection at all
 * (`local`: a file, Chrome's own pages).
 */
export type Security = "secure" | "insecure" | "dangerous" | "local";
const SECURITIES: readonly string[] = ["secure", "insecure", "dangerous", "local"];

export type Sleep = "" | "frozen" | "discarded";
const SLEEPS: readonly string[] = ["", "frozen", "discarded"];

/** A setting a site has for something it may do (docs/bridge.md, "Site controls"). */
export type SiteSetting = "ask" | "allow" | "block";
const SITE_SETTINGS: readonly string[] = ["ask", "allow", "block"];

/** One thing a site may do, as Chrome's content settings say for it. */
export interface SitePermission {
  /** `location`, `camera`, `microphone`, `notifications`, `sound`, `javascript`, `popups`, … */
  kind: string;
  setting: SiteSetting;
  /** The site has its own rule; otherwise it follows every site's default. */
  site: boolean;
  /** A policy or an extension sets it: the person can't change it. */
  managed: boolean;
  /** What it may be set to (`sound` has no `ask`; `usb` has no `allow`). */
  options: SiteSetting[];
}

/** The page's connection, for the site controls' first row. */
export interface SiteConnection {
  level: Security;
  /** Why, among `http`, `certificateError`, `mixedContent`, `contentWithCertificateErrors`, `safeBrowsing`. */
  reasons: string[];
  /** `TLS 1.3`, or empty without TLS. */
  protocol: string;
  certificate: { subject: string; issuer: string; validFrom: number; validTo: number } | null;
}

/** The answer to `site`: the shown page's site, sent again after `sitePermission` and `clearSite`. */
export interface SiteInfo {
  type: "site";
  tab: number;
  url: string;
  /** `https://example.com`; empty for a page with no web origin. */
  origin: string;
  /** The site Chrome groups data by (`example.co.uk`); empty likewise. */
  site: string;
  connection: SiteConnection;
  /** Empty for a page with no web origin. */
  permissions: SitePermission[];
}

/** The site's cookies and other data, counted after `site` (it takes Chrome a moment). */
export interface SiteData {
  type: "siteData";
  tab: number;
  site: string;
  cookies: number;
  bytes: number;
  /** How many owners of data (hosts, origins) the site has. */
  entries: number;
}

/**
 * What a tab's media session says (docs/bridge.md, "Now playing"), sent on its own when it
 * changes; only from a Chrome whose `hello` lists `media`.
 */
export interface TabMedia {
  type: "media";
  tab: number;
  /** `none`: nothing in the tab plays or waits paused. */
  state: "playing" | "paused" | "none";
  /** The page's Media Session metadata; empty for a plain `<video>`. */
  title: string;
  artist: string;
  album: string;
  /** The artwork as a `data:image/png` URL (at most 128 px), or empty. */
  artwork: string;
  /** What the session can do now (`play`, `pause`, `previousTrack`, `nextTrack`, …). */
  actions: MediaAction[];
  /** A player in it shows video. */
  video: boolean;
  /** It is in picture in picture. */
  pip: boolean;
}

export type MediaAction =
  | "play"
  | "pause"
  | "previousTrack"
  | "nextTrack"
  | "seekBackward"
  | "seekForward"
  | "enterPictureInPicture";
const MEDIA_ACTIONS: readonly string[] = [
  "play",
  "pause",
  "previousTrack",
  "nextTrack",
  "seekBackward",
  "seekForward",
  "enterPictureInPicture",
];
const MEDIA_STATES: readonly string[] = ["playing", "paused", "none"];

export type CrashReason = "" | "crashed" | "oom" | "killed";
const CRASH_REASONS: readonly string[] = ["", "crashed", "oom", "killed"];

/** What a Chrome can do beyond version 1's commands, as its `hello` lists it (`clearData`). */
export type EngineFeature = string;

/** Find in page's answer: the matches in `tab`, the active one (1-based, 0 for none), and whether the count is final. */
export interface FindResult {
  type: "findResult";
  tab: number;
  matches: number;
  active: number;
  final: boolean;
}

/** A download, as Chrome keeps it (docs/bridge.md, "Downloads"). */
export interface Download {
  /** Its GUID: what `download` commands name. */
  id: string;
  url: string;
  /** The file's name, as the person sees it. */
  name: string;
  /** Where it is (or will be), in the downloads folder. */
  path: string;
  received: number;
  /** 0 when the size isn't known. */
  total: number;
  /** Bytes a second, while it runs. */
  speed: number;
  state: "progress" | "complete" | "cancelled" | "interrupted";
  paused: boolean;
  canResume: boolean;
  /** Chrome thinks it may harm the computer (`warn`), or knows it does. */
  danger: "" | "warn" | "malicious";
  /** The file was moved or deleted since. */
  removed: boolean;
  /** When it started, in ms since the epoch. */
  started: number;
}

export type DownloadAction = "open" | "show" | "cancel" | "pause" | "resume" | "retry" | "keep" | "discard" | "remove";

/** A page in history: its last visit (that day, for the history view). */
export interface HistoryEntry {
  url: string;
  title: string;
  /** In ms since the epoch. */
  time: number;
}

/** Downloads and history, from Chrome. */
export type LibraryMessage =
  | { type: "downloads"; downloads: Download[] }
  /** The answer to `history` request `request`; `end`: there is nothing older. */
  | { type: "historyResults"; request: number; entries: HistoryEntry[]; end: boolean }
  /** History was deleted: lists of it are stale. */
  | { type: "historyChanged" }
  /** A Chrome command the shell does itself (Ctrl+H with the page focused, …). */
  | { type: "show"; what: ShowWhat }
  /**
   * Where downloads are saved; `managed`: a policy decides it, and the shell can't change it.
   * `ask`: Chrome asks where to save each one (`askManaged`: a policy decides); absent from an
   * older Chrome.
   */
  | { type: "downloadFolder"; path: string; managed: boolean; ask?: boolean; askManaged?: boolean }
  /** Every site with data or permissions of its own (`state/chrome-settings.ts`), answering `sites`. */
  | { type: "sites"; sites: SiteEntry[] }
  /** The languages pages are asked for and spell check, after each change (`available` once). */
  | { type: "languages"; value: Record<string, unknown> }
  /** Printing (`state/print.ts`): the printers, answering `printers`. */
  | { type: "printers"; printers: PrinterInfo[]; default: string }
  /** What `printer` can do; null when Chrome couldn't ask it. */
  | { type: "printerOptions"; printer: string; options: PrinterOptions | null }
  | { type: "printPreview"; preview: PrintPreview }
  | { type: "printed"; printed: Printed }
  /** Every bookmark, after each change (`state/bookmarks.ts`). */
  | { type: "bookmarks"; tree: BookmarkTree }
  /** The whole reading list, after each change, newest first (`state/reading-list.ts`). */
  | { type: "readingList"; entries: ReadingEntry[] }
  /**
   * The bookmark or folder `bookmarkAdd` or `bookmarkImport` request `request` made, and how many
   * bookmarks came with it (an older Chrome doesn't say). An empty `id`: Chromium kept nothing.
   */
  | { type: "bookmarkAdded"; request: number; id: string; added?: number }
  /** `added` of the pages `historyImport` request `request` named are in history now. */
  | { type: "historyImported"; request: number; added: number }
  /** Every extension, and developer mode, after each change (`state/extensions.ts`). */
  | { type: "extensions"; extensions: ExtensionInfo[]; developerMode: boolean }
  /** What "Load unpacked" of `path` made: the extension's `id`, or `error`. */
  | { type: "extensionLoaded"; path: string; id: string; error: string }
  /** An extension added, one that couldn't be, or one Chrome updated (`state/extensions.ts`). */
  | { type: "extensionNews"; news: ExtensionNews };

export type ShowWhat =
  | "history"
  | "downloads"
  | "find"
  | "findNext"
  | "findPrevious"
  | "address"
  | "newTab"
  | "settings"
  | "clearBrowsingData";

const SHOWN: readonly string[] = [
  "history",
  "downloads",
  "find",
  "findNext",
  "findPrevious",
  "address",
  "newTab",
  "settings",
  "clearBrowsingData",
];

/** A context menu row, or a line between groups (docs/bridge.md, "Context menu rows"). */
export type MenuItem = MenuRow | { separator: true };

/** One of the rows Chrome's menu model shows. Rows from before the model carry only `id`, `label` and `enabled`. */
export interface MenuRow {
  /** What `answer {choice}` sends back: an id the shell words itself (`openLinkInNewTab`, `copy`, `undo`, …), or `chrome:<n>` for another of Chrome's rows. */
  id: string;
  /** Chrome's words for it. */
  label: string;
  enabled: boolean;
  /** A check box's or a radio button's row; `checked` says whether it is on. */
  check?: "box" | "radio";
  checked?: boolean;
  /** Its shortcut in Chrome's words ("Ctrl+Z"). */
  keys?: string;
  /** A submenu: the row opens these and runs nothing itself. */
  items?: MenuItem[];
  /** The extension that added it (its id). */
  extension?: string;
}

/** A `<select>`'s option, a group's label, or a line. */
export interface SelectItem {
  label: string;
  kind: "option" | "group" | "separator";
  enabled: boolean;
  checked: boolean;
}

export type PermissionKind = "camera" | "microphone" | "location" | "notifications" | "clipboard";

/**
 * Something Chrome asks the shell to show over a page (docs/bridge.md,
 * "Popups and dialogs"), answered by `id` with `answer`. Places are in the
 * page's coordinates (DIPs from its top left).
 */
export type ShellRequest =
  /** `link`, `image`: the addresses clicked (empty for none, and for a data: image); `selection`: the selected text, at most 1000 characters. */
  | { type: "menu"; id: number; tab: number; x: number; y: number; items: MenuItem[]; link: string; image: string; selection: string }
  | {
      type: "select";
      id: number;
      tab: number;
      x: number;
      y: number;
      width: number;
      height: number;
      selected: number;
      multiple: boolean;
      items: SelectItem[];
    }
  | {
      type: "dialog";
      id: number;
      tab: number;
      kind: "alert" | "confirm" | "prompt" | "beforeunload";
      title: string;
      message: string;
      default: string;
      /** beforeunload: the page is reloading rather than leaving. */
      reload: boolean;
    }
  | { type: "auth"; id: number; tab: number; authority: string; explanation: string; proxy: boolean }
  | { type: "permission"; id: number; tab: number; origin: string; kinds: PermissionKind[]; quiet: boolean }
  | ExtensionInstallRequest
  | PasskeyRequest
  | PickerRequest
  | FileRequest;

/**
 * Chrome's file dialog (docs/bridge.md, "Files"): an `<input type=file>`, Save as, or a download
 * that asks where to save, answered with `paths` (absolute), or dismissed to cancel. `tab` is 0
 * when no tab asked.
 */
export interface FileRequest {
  type: "file";
  id: number;
  tab: number;
  /** One file to open, several, a folder, or a path to save to. */
  kind: "open" | "openMulti" | "folder" | "save";
  /** Chrome's title for it; empty for none. */
  title: string;
  /** Where it opens, or the name (or whole path) a save suggests; empty for none. */
  path: string;
  /** The kinds of file it takes, each with its extensions (no dot); empty for every file. */
  accept: { extensions: string[]; description: string }[];
  /** Whether "All files" may be chosen anyway. */
  allFiles: boolean;
}
const FILE_KINDS: readonly string[] = ["open", "openMulti", "folder", "save"];

/** What a date, time or colour field holds. */
export type PickerKind = "date" | "time" | "datetime-local" | "month" | "week" | "color";
const PICKER_KINDS: readonly string[] = ["date", "time", "datetime-local", "month", "week", "color"];

/**
 * A date, time or colour field's picker (docs/bridge.md, "Pickers"), answered with `value` in the
 * same form, or dismissed. Values are as HTML writes them: `2026-12-14`, `13:45`,
 * `2026-12-14T13:45`, `2026-12`, `2026-W51`, `#2566ad`; empty when the field has none.
 */
export interface PickerRequest {
  type: "picker";
  id: number;
  tab: number;
  kind: PickerKind;
  value: string;
  /** The earliest and latest it takes, in the same form (the field's own limits when it sets none). */
  min: string;
  max: string;
  /** Its step, in milliseconds (months for `month`; 0 for a colour). */
  step: number;
  /** The field, in the page's coordinates. */
  x: number;
  y: number;
  width: number;
  height: number;
}

/** Menu `id`'s rows changed while it shows (spelling suggestions arrive late): these replace them. */
export interface MenuUpdate {
  type: "menuUpdate";
  id: number;
  items: MenuItem[];
}

/** Chrome put request `id` away (a navigation, the tab closing). */
export interface Dismiss {
  type: "dismiss";
  id: number;
}

/**
 * What has the window to itself, which the shell says how to leave (Chrome's
 * own bubble for it is a popup the shell never shows): a page's fullscreen,
 * with the pointer or keyboard locked or not, the pointer locked alone, or
 * the browser's fullscreen (F11); "none" when nothing has.
 */
export type ExclusiveKind =
  | "none"
  | "fullscreen"
  | "fullscreenPointerLock"
  | "pointerLock"
  | "keyboardLock"
  | "browserFullscreen";

export interface ExclusiveAccess {
  type: "exclusiveAccess";
  kind: ExclusiveKind;
  /** The page's origin (`https://example.com`); empty for the browser's fullscreen or an opaque one. */
  origin: string;
}

const EXCLUSIVE_KINDS: readonly string[] = [
  "none",
  "fullscreen",
  "fullscreenPointerLock",
  "pointerLock",
  "keyboardLock",
  "browserFullscreen",
];

export type EngineMessage =
  | { type: "hello"; version: number; features: EngineFeature[] }
  | ExclusiveAccess
  | { type: "tabs"; tabs: EngineTab[] }
  | TabMedia
  | FindResult
  | LibraryMessage
  | ShellRequest
  | Dismiss
  | MenuUpdate
  | SiteInfo
  | SiteData;

/** The person's answer to request `id`; with none of the rest, they dismissed it. */
export interface Answer {
  id: number;
  /** A menu item's id. */
  choice?: string;
  /** A `<select>`'s chosen options. */
  indices?: number[];
  /** A dialog's OK (true) or Cancel (false). */
  accept?: boolean;
  /** A prompt's text. */
  text?: string;
  username?: string;
  password?: string;
  decision?: "allow" | "allowOnce" | "block" | "dismiss";
  /** A picker's value, in the field's form (`PickerRequest`). */
  value?: string;
  /** A file dialog's files, absolute (`FileRequest`). */
  paths?: string[];
  /** The passkey step answered: its sheet stays until Chrome shows the next one, or ends it. */
  step?: number;
  /** A passkey step's choice, by its `index`. */
  pick?: number;
  /** Back to every way a passkey can be used. */
  other?: true;
  /** A security key's PIN. */
  pin?: string;
}

/** What `clearData` clears, and from when (Settings › Privacy). */
export type ClearWhat = "history" | "cookies" | "cache";
export type ClearSince = "hour" | "day" | "week" | "all";

export type EngineCommand =
  /** `url` in `tab`, or in a new tab: shown, or behind the shown one with `background`. */
  /** `asleep` (with `background`): added unloaded, as session restore adds tabs; it loads once shown. */
  | { type: "go"; url: string; tab?: number; background?: boolean; asleep?: boolean }
  | { type: "back" | "forward" | "reload" | "stop" | "close" | "activate"; tab: number }
  /** Mute `tab`'s sound, or unmute it; only to a Chrome whose `hello` lists `mute`. */
  | { type: "mute"; tab: number; muted: boolean }
  /** Play, pause or skip in `tab`'s media session; only to a Chrome whose `hello` lists `media`. */
  | { type: "media"; tab: number; action: "play" | "pause" | "previousTrack" | "nextTrack" }
  /** Leave fullscreen and pointer or keyboard lock in `tab`'s window, as Esc in the page does. */
  | { type: "exitFullscreen"; tab: number }
  /** The scheme pages are told they prefer; a Chrome from before drops it. */
  | { type: "colorScheme"; scheme: "light" | "dark" }
  /** Quit as the person would, keeping the session for next time. */
  | { type: "quit" }
  /** Clear browsing data from `since` on; only to a Chrome whose `hello` lists `clearData`. */
  | { type: "clearData"; what: ClearWhat[]; since: ClearSince }
  /** Find `text` in `tab`: the same text again goes to the next match (or the previous, `forward: false`). */
  | { type: "find"; tab: number; text: string; forward?: boolean; caseSensitive?: boolean }
  /** Stop finding in `tab`; `activate` clicks the active match (a link). */
  | { type: "stopFind"; tab: number; activate?: boolean }
  /** The person's answer to something Chrome asked the shell to show. */
  | ({ type: "answer" } & Answer)
  | { type: "download"; download: string; action: DownloadAction }
  /** Pages in history matching `text` (all, when empty), newest first, visited before `before`. */
  | { type: "history"; request: number; text: string; max?: number; before?: number }
  /** Forget every visit to these pages. */
  | { type: "historyDelete"; urls: string[] }
  /** Forget the visits between `from` and `to` (ms since the epoch; 0 leaves that end open). */
  | { type: "historyClear"; from: number; to: number }
  /** Save downloads in `path` (absolute) from now on; only to a Chrome whose `hello` lists `downloadFolder`. */
  | { type: "downloadFolder"; path: string }
  /** Bookmarks (docs/bridge.md, "Bookmarks"); only to a Chrome whose `hello` lists `bookmarks`. A folder has no `url`. */
  | { type: "bookmarkAdd"; parent: string; index?: number; title: string; url?: string; request?: number }
  | { type: "bookmarkEdit"; id: string; title?: string; url?: string }
  | { type: "bookmarkMove"; id: string; parent: string; index?: number }
  | { type: "bookmarkRemove"; id: string }
  /** The reading list (docs/bridge.md, "Reading list"); only to a Chrome whose `hello` lists `readingList`. Web pages only. */
  | { type: "readingListAdd"; url: string; title: string }
  | { type: "readingListRemove"; url: string }
  | { type: "readingListRead"; url: string; read: boolean }
  /** An import's bookmarks, in a folder `title` in `parent` (other bookmarks when left out). */
  | { type: "bookmarkImport"; parent?: string; title?: string; items: BookmarkItem[]; request?: number }
  /** An import's history, as Chrome's own importer writes it; `hello` lists `historyImport`. */
  | { type: "historyImport"; from: string; entries: HistoryPage[]; request?: number }
  /** Extensions (docs/bridge.md, "Extensions"); only to a Chrome whose `hello` lists `extensions`. */
  | { type: "extensionEnable"; id: string; enabled: boolean }
  | { type: "extensionRemove"; id: string }
  | { type: "extensionReload"; id: string }
  | { type: "extensionSiteAccess"; id: string; access: Exclude<SiteAccess, "none"> }
  | { type: "extensionSiteAccess"; id: string; site: string; granted: boolean }
  | { type: "extensionDeveloperMode"; on: boolean }
  | { type: "extensionLoadUnpacked"; path: string }
  /** A click on the extension's button on `tab`: a popup opens in a Glance (on macOS in its own bubble, `onPopup`). */
  | { type: "extensionAction"; id: string; tab: number }
  /** Closes the extension popup that is open (macOS). */
  | { type: "popupClose" }
  /** Installs a `.crx` (absolute), asking the person first; developer mode only. Only to a Chrome whose `hello` lists `extensionInstall`. */
  | { type: "extensionInstallFile"; path: string }
  /** Settings from Chrome (docs/bridge.md, "Settings from Chrome"); each only to a Chrome whose `hello` lists `sites`, `languages` or `downloadAsk`. */
  | { type: "sites" }
  /** Deletes the site's data and its own permissions, as Chrome's "Delete data and permissions"; Chrome answers `sites`. */
  | { type: "forgetSite"; site: string }
  /** Asks pages for these languages, in this order (a policy's stay first). */
  | { type: "languages"; languages: string[] }
  /** Spell check on or off, and in which languages (left out: as they are). */
  | { type: "spellCheck"; on: boolean; languages?: string[] }
  | { type: "downloadAsk"; on: boolean }
  /** Printing (docs/bridge.md, "Printing"); only to a Chrome whose `hello` lists `print`. */
  | { type: "printers" }
  | { type: "printerOptions"; printer: string }
  /** Lays `tab` out; Chrome answers `printPreview` with `request` (a newer request drops older ones). */
  | ({ type: "printPreview"; tab: number; request: number } & PrintLayout)
  /** Prints (or saves) `tab`'s last preview; Chrome answers `printed`. */
  | ({ type: "print"; tab: number; request: number } & PrintJob)
  /** Zoom `tab` in, out, back to 100 %, or to `percent` (25–500); only to a Chrome whose `hello` lists `zoom`. */
  | { type: "zoom"; tab: number; how: ZoomHow; percent?: number }
  /** Put `tab` to sleep (Chrome discards it; never the tab it shows); `hello` lists `sleep`. */
  | { type: "sleep"; tab: number }
  /** Open a copy of `tab` beside it, with its history; `hello` lists `duplicate`. */
  | { type: "duplicate"; tab: number }
  | { type: "devtools"; tab: number }
  /** Ask for `tab`'s site (`site`, then `siteData`); `hello` lists `site`. */
  | { type: "site"; tab: number }
  /** Set what `tab`'s site may do; `default` drops the site's own rule. Chrome sends `site` again. */
  | { type: "sitePermission"; tab: number; kind: string; setting: SiteSetting | "default" }
  /**
   * Settings › Sites: set a site's own rule by its pattern (as `sites` gives it), no tab needed;
   * `default` drops it. Chrome sends `sites` again. `hello` lists `sitePatterns`.
   */
  | { type: "sitePermission"; pattern: string; kind: string; setting: SiteSetting | "default" }
  /** Clear the cookies and site data of `tab`'s site. Chrome sends `site` and `siteData` again. */
  | { type: "clearSite"; tab: number }
  | { type: "pane"; tab: number }
  | { type: "unpane"; tab: number; activate?: boolean }
  | { type: "glance"; url: string; tab?: number };

export type ZoomHow = "in" | "out" | "reset" | "set";

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

function parseTab(value: unknown, favicons?: ReadonlyMap<number, string>): EngineTab | null {
  if (!isRecord(value)) return null;
  const { id, window, title, url, loading, back, forward, active } = value;
  if (typeof id !== "number" || typeof window !== "number") return null;
  if (typeof title !== "string" || typeof url !== "string") return null;
  if (typeof loading !== "boolean" || typeof back !== "boolean") return null;
  if (typeof forward !== "boolean" || typeof active !== "boolean") return null;
  // Only negotiated Mac snapshots omit unchanged icons. An explicit empty
  // string clears the previous page's image, even on a same-site navigation.
  const icon = value.favicon === undefined ? favicons?.get(id) : value.favicon;
  const favicon = typeof icon === "string" && icon.startsWith("data:image/") ? icon : "";
  const progress = typeof value.progress === "number" ? Math.min(1, Math.max(0, value.progress)) : loading ? 0 : 1;
  const crashed = (CRASH_REASONS.includes(value.crashed as string) ? value.crashed : "") as CrashReason;
  const target = typeof value.target === "string" ? value.target : "";
  // A Chrome from before sound sends neither: no speaker.
  const audible = value.audible === true;
  const muted = value.muted === true;
  // Zoom at 100 %, and a tab awake, say nothing; a Chrome from before them sends none.
  const zoom = typeof value.zoom === "number" && value.zoom > 0 && value.zoom !== 100 ? value.zoom : undefined;
  const security = SECURITIES.includes(value.security as string) ? (value.security as Security) : undefined;
  const sleep = SLEEPS.includes(value.sleep as string) && value.sleep !== "" ? (value.sleep as Exclude<Sleep, "">) : undefined;
  return {
    id,
    window,
    title,
    url,
    loading,
    back,
    forward,
    active,
    favicon,
    progress,
    crashed,
    target,
    audible,
    muted,
    ...(zoom !== undefined ? { zoom } : {}),
    ...(security !== undefined ? { security } : {}),
    ...(sleep !== undefined ? { sleep } : {}),
    ...(typeof value.inspects === "number" ? { inspects: value.inspects } : {}),
  };
}

const str = (value: unknown): string => (typeof value === "string" ? value : "");

/** How deep submenus go before the rest is dropped. */
const MENU_DEPTH = 4;

function menuItems(list: unknown[], depth: number): MenuItem[] {
  return list.filter(isRecord).map((item): MenuItem => {
    if (item.separator === true) return { separator: true };
    const row: MenuRow = { id: str(item.id), label: str(item.label), enabled: item.enabled !== false };
    if (item.check === "box" || item.check === "radio") {
      row.check = item.check;
      row.checked = item.checked === true;
    }
    if (typeof item.keys === "string" && item.keys) row.keys = item.keys;
    if (Array.isArray(item.items) && depth < MENU_DEPTH) row.items = menuItems(item.items, depth + 1);
    if (typeof item.extension === "string" && item.extension) row.extension = item.extension;
    return row;
  });
}
const num = (value: unknown): number => (typeof value === "number" && Number.isFinite(value) ? value : 0);
const PERMISSIONS: readonly string[] = ["camera", "microphone", "location", "notifications", "clipboard"];
const DIALOGS: readonly string[] = ["alert", "confirm", "prompt", "beforeunload"];

function parseRequest(value: Record<string, unknown>): ShellRequest | null {
  const { id, tab } = value;
  if (typeof id !== "number" || typeof tab !== "number") return null;
  switch (value.type) {
    case "menu": {
      if (!Array.isArray(value.items)) return null;
      const items = menuItems(value.items, 0);
      return { type: "menu", id, tab, x: num(value.x), y: num(value.y), items, link: str(value.link), image: str(value.image), selection: str(value.selection) };
    }
    case "select": {
      if (!Array.isArray(value.items)) return null;
      const items: SelectItem[] = value.items.filter(isRecord).map((item) => ({
        label: str(item.label),
        kind: item.kind === "group" || item.kind === "separator" ? item.kind : "option",
        enabled: item.enabled !== false,
        checked: item.checked === true,
      }));
      return {
        type: "select",
        id,
        tab,
        x: num(value.x),
        y: num(value.y),
        width: num(value.width),
        height: num(value.height),
        selected: typeof value.selected === "number" ? value.selected : -1,
        multiple: value.multiple === true,
        items,
      };
    }
    case "dialog":
      if (!DIALOGS.includes(value.kind as string)) return null;
      return {
        type: "dialog",
        id,
        tab,
        kind: value.kind as "alert" | "confirm" | "prompt" | "beforeunload",
        title: str(value.title),
        message: str(value.message),
        default: str(value.default),
        reload: value.reload === true,
      };
    case "auth":
      return {
        type: "auth",
        id,
        tab,
        authority: str(value.authority),
        explanation: str(value.explanation),
        proxy: value.proxy === true,
      };
    case "permission": {
      if (!Array.isArray(value.kinds)) return null;
      const kinds = value.kinds.filter((kind): kind is PermissionKind => PERMISSIONS.includes(kind as string));
      if (kinds.length === 0) return null;
      return { type: "permission", id, tab, origin: str(value.origin), kinds, quiet: value.quiet === true };
    }
    case "extensionInstall":
      return parseExtensionInstall(value, id, tab);
    case "passkey":
      return parsePasskey(value, id, tab);
    case "picker":
      if (!PICKER_KINDS.includes(value.kind as string)) return null;
      return {
        type: "picker",
        id,
        tab,
        kind: value.kind as PickerKind,
        value: str(value.value),
        min: str(value.min),
        max: str(value.max),
        step: Math.max(0, num(value.step)),
        x: num(value.x),
        y: num(value.y),
        width: num(value.width),
        height: num(value.height),
      };
    case "file": {
      if (!FILE_KINDS.includes(value.kind as string)) return null;
      const accept = (Array.isArray(value.accept) ? value.accept : []).filter(isRecord).map((type) => ({
        extensions: (Array.isArray(type.extensions) ? type.extensions : []).filter((e): e is string => typeof e === "string" && e !== ""),
        description: str(type.description),
      }));
      return {
        type: "file",
        id,
        tab,
        kind: value.kind as FileRequest["kind"],
        title: str(value.title),
        path: str(value.path),
        accept: accept.filter((type) => type.extensions.length > 0),
        allFiles: value.allFiles === true,
      };
    }
    default:
      return null;
  }
}

/** One line from Chrome; null for a malformed or unknown one. */
export function parseEngineLine(line: string, favicons?: ReadonlyMap<number, string>): EngineMessage | null {
  let value: unknown;
  try {
    value = JSON.parse(line);
  } catch {
    return null;
  }
  if (!isRecord(value)) return null;
  if (value.type === "hello" && typeof value.version === "number") {
    // A Chrome from before features lists none.
    const features = Array.isArray(value.features) ? value.features.filter((f): f is string => typeof f === "string") : [];
    return { type: "hello", version: value.version, features };
  }
  const request = parseRequest(value);
  if (request) return request;
  if (value.type === "dismiss" && typeof value.id === "number") return { type: "dismiss", id: value.id };
  if (value.type === "menuUpdate" && typeof value.id === "number" && Array.isArray(value.items)) {
    return { type: "menuUpdate", id: value.id, items: menuItems(value.items, 0) };
  }
  if (value.type === "exclusiveAccess" && EXCLUSIVE_KINDS.includes(value.kind as string)) {
    return { type: "exclusiveAccess", kind: value.kind as ExclusiveKind, origin: str(value.origin) };
  }
  if (value.type === "findResult") {
    const { tab, matches, active, final } = value;
    if (typeof tab !== "number" || typeof matches !== "number" || typeof active !== "number") return null;
    return { type: "findResult", tab, matches, active, final: final === true };
  }
  if (value.type === "media") return parseMedia(value);
  if (value.type === "site") return parseSite(value);
  if (value.type === "siteData") return parseSiteData(value);
  const library = parseLibrary(value);
  if (library) return library;
  if (value.type === "tabs" && Array.isArray(value.tabs)) {
    const tabs = value.tabs.map((tab: unknown) => parseTab(tab, favicons));
    if (!tabs.every((tab) => tab !== null)) return null;
    // A Chrome from before split view sends no windows: every tab is the main window's.
    const windows = Array.isArray(value.windows) ? value.windows.map(parseWindow).filter((w) => w !== null) : [];
    return { type: "tabs", tabs: withPanes(tabs as EngineTab[], windows) };
  }
  return null;
}

function parseMedia(value: Record<string, unknown>): TabMedia | null {
  if (typeof value.tab !== "number" || !MEDIA_STATES.includes(value.state as string)) return null;
  const actions = Array.isArray(value.actions)
    ? value.actions.filter((a): a is MediaAction => MEDIA_ACTIONS.includes(a as string))
    : [];
  const artwork = str(value.artwork);
  return {
    type: "media",
    tab: value.tab,
    state: value.state as TabMedia["state"],
    title: str(value.title),
    artist: str(value.artist),
    album: str(value.album),
    artwork: artwork.startsWith("data:image/") ? artwork : "",
    actions,
    video: value.video === true,
    pip: value.pip === true,
  };
}

function parsePermission(value: unknown): SitePermission | null {
  if (!isRecord(value) || typeof value.kind !== "string" || value.kind === "") return null;
  if (!SITE_SETTINGS.includes(value.setting as string)) return null;
  const options = Array.isArray(value.options)
    ? value.options.filter((o): o is SiteSetting => SITE_SETTINGS.includes(o as string))
    : [];
  return { kind: value.kind, setting: value.setting as SiteSetting, site: value.site === true, managed: value.managed === true, options };
}

function parseSite(value: Record<string, unknown>): SiteInfo | null {
  if (typeof value.tab !== "number" || !isRecord(value.connection)) return null;
  const c = value.connection;
  const cert = isRecord(c.certificate) ? c.certificate : null;
  return {
    type: "site",
    tab: value.tab,
    url: str(value.url),
    origin: str(value.origin),
    site: str(value.site),
    connection: {
      level: (SECURITIES.includes(c.level as string) ? c.level : "local") as Security,
      reasons: Array.isArray(c.reasons) ? c.reasons.filter((r): r is string => typeof r === "string") : [],
      protocol: str(c.protocol),
      certificate: cert
        ? { subject: str(cert.subject), issuer: str(cert.issuer), validFrom: num(cert.validFrom), validTo: num(cert.validTo) }
        : null,
    },
    permissions: Array.isArray(value.permissions) ? value.permissions.map(parsePermission).filter((p) => p !== null) : [],
  };
}

function parseSiteData(value: Record<string, unknown>): SiteData | null {
  if (typeof value.tab !== "number" || !isRecord(value.data)) return null;
  const d = value.data;
  return {
    type: "siteData",
    tab: value.tab,
    site: str(value.site),
    cookies: Math.max(0, num(d.cookies)),
    bytes: Math.max(0, num(d.bytes)),
    entries: Math.max(0, num(d.entries)),
  };
}

const DOWNLOAD_STATES: readonly string[] = ["progress", "complete", "cancelled", "interrupted"];

function parseDownload(value: unknown): Download | null {
  if (!isRecord(value) || typeof value.id !== "string" || value.id === "") return null;
  return {
    id: value.id,
    url: str(value.url),
    name: str(value.name),
    path: str(value.path),
    received: Math.max(0, num(value.received)),
    total: Math.max(0, num(value.total)),
    speed: Math.max(0, num(value.speed)),
    state: (DOWNLOAD_STATES.includes(value.state as string) ? value.state : "interrupted") as Download["state"],
    paused: value.paused === true,
    canResume: value.canResume === true,
    danger: value.danger === "warn" || value.danger === "malicious" ? value.danger : "",
    removed: value.removed === true,
    started: num(value.started),
  };
}

function parseLibrary(value: Record<string, unknown>): LibraryMessage | null {
  if (value.type === "downloads" && Array.isArray(value.downloads)) {
    return { type: "downloads", downloads: value.downloads.map(parseDownload).filter((d) => d !== null) };
  }
  if (value.type === "historyResults" && typeof value.request === "number" && Array.isArray(value.entries)) {
    const entries = value.entries
      .filter(isRecord)
      .filter((entry) => typeof entry.url === "string" && entry.url !== "")
      .map((entry) => ({ url: str(entry.url), title: str(entry.title), time: num(entry.time) }));
    return { type: "historyResults", request: value.request, entries, end: value.end === true };
  }
  if (value.type === "historyChanged") return { type: "historyChanged" };
  if (value.type === "downloadFolder" && typeof value.path === "string" && value.path.startsWith("/")) {
    return {
      type: "downloadFolder",
      path: value.path,
      managed: value.managed === true,
      ...(typeof value.ask === "boolean" ? { ask: value.ask, askManaged: value.askManaged === true } : {}),
    };
  }
  if (value.type === "sites") {
    const sites = parseSites(value);
    return sites ? { type: "sites", sites } : null;
  }
  if (value.type === "languages" && Array.isArray(value.languages)) return { type: "languages", value };
  if (value.type === "printers") {
    const printers = parsePrinters(value);
    return printers ? { type: "printers", printers, default: typeof value.default === "string" ? value.default : "" } : null;
  }
  if (value.type === "printerOptions" && typeof value.printer === "string")
    return { type: "printerOptions", printer: value.printer, options: parsePrinterOptions(value) };
  if (value.type === "printPreview") {
    const preview = parsePrintPreview(value);
    return preview ? { type: "printPreview", preview } : null;
  }
  if (value.type === "printed") {
    const printed = parsePrinted(value);
    return printed ? { type: "printed", printed } : null;
  }
  if (value.type === "show" && SHOWN.includes(value.what as string)) return { type: "show", what: value.what as ShowWhat };
  if (value.type === "readingList") {
    const entries = parseReadingList(value);
    return entries ? { type: "readingList", entries } : null;
  }
  if (value.type === "bookmarks") {
    const tree = parseBookmarks(value);
    return tree ? { type: "bookmarks", tree } : null;
  }
  if (value.type === "bookmarkAdded" && typeof value.request === "number" && typeof value.id === "string") {
    return { type: "bookmarkAdded", request: value.request, id: value.id, ...(typeof value.added === "number" ? { added: value.added } : {}) };
  }
  if (value.type === "historyImported" && typeof value.request === "number") {
    return { type: "historyImported", request: value.request, added: Math.max(0, num(value.added)) };
  }
  if (value.type === "extensions") {
    const extensions = parseExtensions(value);
    return extensions ? { type: "extensions", ...extensions } : null;
  }
  if (value.type === "extensionLoaded" && typeof value.path === "string") {
    return { type: "extensionLoaded", path: value.path, id: str(value.id), error: str(value.error) };
  }
  if (value.type === "extensionInstalled" && typeof value.id === "string") {
    return { type: "extensionNews", news: { kind: "installed", id: value.id, name: str(value.name) } };
  }
  if (value.type === "extensionInstallFailed") {
    return { type: "extensionNews", news: { kind: "failed", message: str(value.message) } };
  }
  if (value.type === "extensionUpdated" && typeof value.id === "string") {
    return { type: "extensionNews", news: { kind: "updated", id: value.id, name: str(value.name), from: str(value.from), to: str(value.to) } };
  }
  return null;
}

export function encodeCommand(command: EngineCommand): string {
  return `${JSON.stringify(command)}\n`;
}

/** Splits a stream into lines, keeping the unfinished end for the next chunk. */
export class LineReader {
  #pending = "";

  push(chunk: string): string[] {
    this.#pending += chunk;
    const lines = this.#pending.split("\n");
    this.#pending = lines.pop() ?? "";
    return lines.filter((line) => line.length > 0);
  }
}
