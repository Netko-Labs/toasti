/**
 * The context menus' words, icons and keys (the Menus board). Chrome sends
 * its page, link and image menus by item id (docs/bridge.md, "Popups and
 * dialogs"); the shell names them in its own words, adds what it does itself
 * (a clean link of the page, the zoom row), and keeps the items in Chrome's
 * groups. Pure, so it is tested without drawing.
 *
 * A link's menu takes the link's address from the request (`link`): Open in
 * Space (a list of the other Spaces in the menu's place) and Copy clean link
 * are the shell's; Open in Glance, Open in split and Save link as are
 * Chrome's, and Open in split shows only while a pane can still be added.
 * Read later (Chrome's reading list) follows Save link as.
 *
 * With Chrome's own model (docs/bridge.md, "Context menu rows") the rows are
 * Chrome's, in its order: spelling suggestions and Add to dictionary first,
 * Undo, Redo, Paste as plain text, searching the selection (with the engine
 * the person picked, `searchSelection`), a video's and an audio's rows, a
 * frame's and a PDF's, check marks and radio dots, disabled rows and
 * submenus; a row the shell has no words for keeps Chrome's. A row's keys
 * are Chrome's, written as this platform writes them, and shown only where
 * they were seen to work under a focused page (the editing keys, Back,
 * Forward, Reload, View source), and not a chord the shell takes for
 * itself (`taken`, the page's `passKeys`: ❖S is the sidebar's on Dashi). Rows with no surface under Toasti are left out (Picture in
 * picture, Emoji), and Chrome's Language settings opens Toasti's.
 *
 * Left out, for want of a command that works: Print (no print sheet yet)
 * and Search for this image (no image search). Chrome leaves them out too.
 */
import type { MenuItem, MenuRow } from "../bridge/protocol.ts";
import { shortcutLabel, type Platform } from "../platform.ts";
import type { IconName } from "../shell/icons.tsx";

/** One row of a context menu, or a line between groups. */
export type MenuEntry =
  | ChromeEntry
  /** Copies `url` (the page's, or the link's) without trackers. */
  | { kind: "cleanLink"; url: string }
  /** A link's "Open in Space ›": the other Spaces, in the menu's place. */
  | { kind: "openInSpace"; url: string }
  /** A link's "Read later": keeps it on the reading list, or takes it off (`kept`). */
  | { kind: "readLater"; url: string; kept: boolean }
  | { kind: "zoom" }
  | { kind: "line" };

/** One of Chrome's rows, in the shell's words where it has them. */
export interface ChromeEntry {
  kind: "chrome";
  id: string;
  label: string;
  icon: IconName | null;
  keys: string | null;
  enabled: boolean;
  /** A check box's or a radio button's row, and whether it is on (Loop, Show all controls). */
  check?: "box" | "radio";
  checked?: boolean;
  /** A submenu's rows: the row opens them and runs nothing itself. */
  items?: SubEntry[];
}

/** A row of a submenu: Chrome's, or a line. */
export type SubEntry = ChromeEntry | { kind: "line" };

const WORDS: Record<string, { label: string; icon: IconName }> = {
  openLinkInNewTab: { label: "Open in new tab", icon: "plus" },
  openLinkInGlance: { label: "Open in Glance", icon: "eye" },
  openLinkInSplit: { label: "Open in split", icon: "split" },
  copyLink: { label: "Copy link", icon: "copy" },
  saveLinkAs: { label: "Save link as…", icon: "download" },
  openImageInNewTab: { label: "Open image in new tab", icon: "plus" },
  saveImage: { label: "Save image", icon: "download" },
  copyImage: { label: "Copy image", icon: "copy" },
  copyImageAddress: { label: "Copy image link", icon: "link" },
  undo: { label: "Undo", icon: "arrow-counter-clockwise" },
  redo: { label: "Redo", icon: "arrow-clockwise" },
  cut: { label: "Cut", icon: "scissors" },
  copy: { label: "Copy", icon: "copy" },
  paste: { label: "Paste", icon: "clipboard-text" },
  pasteAsPlainText: { label: "Paste as plain text", icon: "text-aa" },
  selectAll: { label: "Select all", icon: "selection-all" },
  back: { label: "Back", icon: "back" },
  forward: { label: "Forward", icon: "forward" },
  reload: { label: "Reload", icon: "reload" },
  savePage: { label: "Save page", icon: "download" },
  find: { label: "Find on page", icon: "search" },
  viewSource: { label: "View source", icon: "code" },
  inspect: { label: "Inspect", icon: "terminal-window" },
  searchSelection: { label: "Search for", icon: "search" },
  languageSettings: { label: "Language settings", icon: "translate" },
};

/**
 * Chrome's rows the shell treats apart, by Chrome's command (`chrome_command_ids.h`; the engine
 * sends them as `chrome:<n>`).
 */
export const CHROME_ROWS = {
  /** A video's own Picture in Picture: Chrome's window for it isn't drawn under Toasti (docs/bridge.md). */
  pictureInPicture: "chrome:50137",
  /** The desktop's emoji panel, which Chrome can't open from inside Toasti's window. */
  emoji: "chrome:50220",
  /** Chrome's language settings, a WebUI page: Toasti's Settings › Languages instead. */
  languageSettings: "chrome:50164",
} as const;

/** What has no surface under Toasti: no row. */
const NO_SURFACE: ReadonlySet<string> = new Set([CHROME_ROWS.pictureInPicture, CHROME_ROWS.emoji]);

/**
 * The rows whose keys were seen to work under a focused page, with real keys on 2026-12-17: the
 * editing ones (Blink's own) and Chrome's Back, Forward, Reload and View source. Save (Chrome's own
 * Save Page As, not the row's) and a PDF's Rotate weren't, and show none.
 */
const PAGE_KEYS: ReadonlySet<string> = new Set(["undo", "redo", "cut", "copy", "paste", "pasteAsPlainText", "selectAll", "back", "forward", "reload", "viewSource"]);

/** The keys the shell itself takes for an item (`keyAction` in `Shell.tsx`), else Chrome's that work in the page. */
function keysOf(id: string, platform: Platform, chrome: string | undefined, taken: ReadonlySet<string>): string | null {
  if (id === "find") return shortcutLabel(platform, "F");
  // ⌥-click opens a link in a Glance (patch 0015).
  if (id === "openLinkInGlance") return platform === "dashi" || platform === "mac" ? "⌥ click" : "Alt+click";
  const chord = chrome && PAGE_KEYS.has(id) ? chordOf(chrome) : null;
  return chord && !taken.has(chord.accelerator) ? writeChord(chord, platform) : null;
}

/** A shortcut as Chrome words it ("Ctrl+Shift+Z", "Alt+Left Arrow", "Ctrl+]"). */
interface Chord {
  ctrl: boolean;
  alt: boolean;
  shift: boolean;
  /** The key, in the window's names ("z", "left", "]"). */
  key: string;
  /** As the page's `passKeys` write it ("ctrl+shift+z"). */
  accelerator: string;
}

const KEY_NAMES: Record<string, string> = {
  "left arrow": "left",
  "right arrow": "right",
  "up arrow": "up",
  "down arrow": "down",
  left: "left",
  right: "right",
  up: "up",
  down: "down",
  home: "home",
  end: "end",
  "page up": "pageup",
  "page down": "pagedown",
  delete: "delete",
  del: "delete",
  backspace: "backspace",
  enter: "enter",
  tab: "tab",
  space: "space",
};

/** Chrome's words for a shortcut as a chord, or null for one the shell doesn't read (no key, an unknown modifier). */
export function chordOf(text: string): Chord | null {
  // The key is what follows the last "+" that ends a modifier ("Ctrl++" is the plus key).
  const parts: string[] = [];
  let rest = text.trim();
  for (;;) {
    const match = /^(Ctrl|Alt|Shift)\+/i.exec(rest);
    if (!match) break;
    parts.push((match[1] as string).toLowerCase());
    rest = rest.slice(match[0].length);
  }
  if (rest === "" || /\+./.test(rest.slice(1))) return null;
  const named = KEY_NAMES[rest.toLowerCase()];
  const key = named ?? (rest.length === 1 ? rest.toLowerCase() : /^F([1-9]|1[0-2])$/i.test(rest) ? rest.toLowerCase() : null);
  if (key === null) return null;
  const ctrl = parts.includes("ctrl");
  const alt = parts.includes("alt");
  const shift = parts.includes("shift");
  const accelerator = [ctrl ? "ctrl" : "", alt ? "alt" : "", shift ? "shift" : "", key].filter(Boolean).join("+");
  return { ctrl, alt, shift, key, accelerator };
}

const ARROWS: Record<string, string> = { left: "←", right: "→", up: "↑", down: "↓" };
const SPOKEN: Record<string, string> = { pageup: "Page Up", pagedown: "Page Down", backspace: "Backspace", delete: "Delete", enter: "Enter", tab: "Tab", space: "Space", home: "Home", end: "End" };

/**
 * A chord as this platform writes it: on Dashi Ctrl is ❖ (its ❖ chords reach the page as Ctrl),
 * on macOS ⌘; there ⌥ and ⇧ go before the key, as the shell's own (`shortcutLabel`).
 */
function writeChord(chord: Chord, platform: Platform): string {
  const symbols = platform === "dashi" || platform === "mac";
  const key = symbols ? (ARROWS[chord.key] ?? SPOKEN[chord.key] ?? chord.key.toUpperCase()) : (SPOKEN[chord.key] ?? (ARROWS[chord.key] ? `${chord.key[0]?.toUpperCase()}${chord.key.slice(1)}` : chord.key.toUpperCase()));
  if (symbols) return `${chord.ctrl ? (platform === "dashi" ? "❖" : "⌘") : ""}${chord.alt ? "⌥" : ""}${chord.shift ? "⇧" : ""}${key}`;
  return [chord.ctrl ? "Ctrl" : "", chord.alt ? "Alt" : "", chord.shift ? "Shift" : "", key].filter(Boolean).join("+");
}

/** What the shell adds to a menu of its own: the page's clean link, the zoom row, a link's Space list and split. */
export interface MenuExtras {
  /** The page's address, for its clean link (none off the web). */
  page: string | null;
  zoom: boolean;
  /** The link clicked (the request's `link`), empty for none. */
  link: string;
  /** Whether there is another Space to open a link in. */
  spaces: boolean;
  /** Whether a pane can still be added (Open in split). */
  split: boolean;
  /** Chrome's reading list, when it has one: a web link's menu offers Read later. */
  readingList?: readonly { url: string }[];
  /** The search engine the person picked, by name: searching the selection says it. */
  engine?: string | null;
  /** The chords the shell takes from a page (`passKeys`): a row's keys among them aren't shown. */
  taken?: readonly string[];
}

/**
 * A context menu as drawn: Chrome's items in the shell's words, and on the
 * page's own menu (the one with Reload) a clean link of the page before
 * Save page, and the zoom row in its own group before View source.
 */
export function menuEntries(items: readonly MenuItem[], platform: Platform, extras: MenuExtras): MenuEntry[] {
  const page = items.some((item) => "id" in item && item.id === "reload");
  const webLink = /^https?:/.test(extras.link);
  const out: MenuEntry[] = [];
  const taken = new Set(extras.taken ?? []);
  // Read later goes with the link's Copy and Save, last of them.
  const readAfter = items.some((item) => "id" in item && item.id === "saveLinkAs") ? "saveLinkAs" : "copyLink";
  let linked = false;
  let zoomed = false;
  for (const [i, item] of items.entries()) {
    if ("separator" in item) {
      out.push({ kind: "line" });
      continue;
    }
    if (page && extras.page !== null && !linked && (item.id === "savePage" || item.id === "find")) {
      out.push({ kind: "cleanLink", url: extras.page });
      linked = true;
    }
    if (item.id === "openLinkInSplit" && !extras.split) {
      if (webLink && extras.spaces) out.push({ kind: "openInSpace", url: extras.link });
      continue;
    }
    if (page && extras.zoom && !zoomed && (item.id === "viewSource" || item.id === "inspect")) {
      out.push({ kind: "line" }, { kind: "zoom" }, { kind: "line" });
      zoomed = true;
    }
    const entry = chromeEntry(item, platform, extras, taken);
    if (!entry) continue;
    out.push(entry);
    // The link's own: Open in Space after Chrome's ways to open it, Copy clean link after Copy link.
    const next = items[i + 1];
    const opensLast = item.id.startsWith("openLinkIn") && !(next && "id" in next && next.id.startsWith("openLinkIn"));
    if (opensLast && webLink && extras.spaces) out.push({ kind: "openInSpace", url: extras.link });
    if (item.id === "copyLink" && webLink) out.push({ kind: "cleanLink", url: extras.link });
    if (item.id === readAfter && webLink && extras.readingList) {
      out.push({ kind: "readLater", url: extras.link, kept: extras.readingList.some((entry) => entry.url === extras.link) });
    }
  }
  // View source and Inspect are one group, as on the board.
  return tidy(out.filter((entry, i) => !(entry.kind === "line" && isChrome(out[i - 1], "viewSource") && isChrome(out[i + 1], "inspect"))));
}

/** One of Chrome's rows in the shell's words, its submenu's rows too. */
function chromeEntry(item: MenuRow, platform: Platform, extras: MenuExtras, taken: ReadonlySet<string>): ChromeEntry | null {
  if (NO_SURFACE.has(item.id)) return null;
  const id = item.id === CHROME_ROWS.languageSettings ? "languageSettings" : item.id;
  const words = WORDS[id];
  const entry: ChromeEntry = {
    kind: "chrome",
    id,
    label: item.id === "searchSelection" ? searchLabel(item.label, extras.engine ?? null) : (words?.label ?? item.label),
    icon: words?.icon ?? null,
    keys: keysOf(item.id, platform, item.keys, taken),
    enabled: item.enabled,
  };
  if (item.check) {
    entry.check = item.check;
    entry.checked = item.checked === true;
  }
  if (item.items) {
    const rows = tidy(item.items.flatMap((sub): SubEntry[] => {
      if ("separator" in sub) return [{ kind: "line" }];
      const row = chromeEntry(sub, platform, extras, taken);
      return row ? [row] : [];
    }));
    // A submenu with nothing in it is no row.
    if (!rows.some((row) => row.kind === "chrome")) return null;
    entry.items = rows;
  }
  return entry;
}

/**
 * Searching the selection, with the engine the person picked: Chrome says "Search for “…”" (the
 * selection already shortened), the shell "Search DuckDuckGo for “…”". With none picked yet, the
 * search asks for one, and the row says no name.
 */
export function searchLabel(chrome: string, engine: string | null): string {
  const quoted = /“.*”$/s.exec(chrome)?.[0];
  if (!quoted) return chrome;
  return engine ? `Search ${engine} for ${quoted}` : `Search for ${quoted}`;
}

function isChrome(entry: MenuEntry | undefined, id: string): boolean {
  return entry?.kind === "chrome" && entry.id === id;
}

/** No line first, last, or twice in a row. */
function tidy<T extends { kind: string }>(entries: T[]): T[] {
  const out: T[] = [];
  for (const entry of entries) {
    if (entry.kind === "line" && (out.length === 0 || out.at(-1)?.kind === "line")) continue;
    out.push(entry);
  }
  while (out.at(-1)?.kind === "line") out.pop();
  return out;
}

/** The tabs "Close tabs below" closes: Today's after this one in the sidebar (not pinned, not in a folder). */
export function tabsBelow<T extends { id: string; pinned?: boolean; folder?: string }>(tabs: readonly T[], id: string): T[] {
  const today = tabs.filter((tab) => !tab.pinned && tab.folder === undefined);
  const at = today.findIndex((tab) => tab.id === id);
  return at < 0 ? [] : today.slice(at + 1);
}

/** The tabs "Close other tabs" closes: Today's but this one; pinned tabs and folders stay. */
export function otherTabs<T extends { id: string; pinned?: boolean; folder?: string }>(tabs: readonly T[], id: string): T[] {
  return tabs.filter((tab) => !tab.pinned && tab.folder === undefined && tab.id !== id);
}
