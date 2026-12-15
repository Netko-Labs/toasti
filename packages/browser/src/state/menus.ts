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
 * Left out, for want of a command that works: Print (no print sheet yet)
 * and Search for this image (no image search).
 */
import type { MenuItem } from "../bridge/protocol.ts";
import { shortcutLabel, type Platform } from "../platform.ts";
import type { IconName } from "../shell/icons.tsx";

/** One row of a context menu, or a line between groups. */
export type MenuEntry =
  | { kind: "chrome"; id: string; label: string; icon: IconName | null; keys: string | null; enabled: boolean }
  /** Copies `url` (the page's, or the link's) without trackers. */
  | { kind: "cleanLink"; url: string }
  /** A link's "Open in Space ›": the other Spaces, in the menu's place. */
  | { kind: "openInSpace"; url: string }
  /** A link's "Read later": keeps it on the reading list, or takes it off (`kept`). */
  | { kind: "readLater"; url: string; kept: boolean }
  | { kind: "zoom" }
  | { kind: "line" };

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
  cut: { label: "Cut", icon: "scissors" },
  copy: { label: "Copy", icon: "copy" },
  paste: { label: "Paste", icon: "clipboard-text" },
  selectAll: { label: "Select all", icon: "selection-all" },
  back: { label: "Back", icon: "back" },
  forward: { label: "Forward", icon: "forward" },
  reload: { label: "Reload", icon: "reload" },
  savePage: { label: "Save page", icon: "download" },
  find: { label: "Find on page", icon: "search" },
  viewSource: { label: "View source", icon: "code" },
  inspect: { label: "Inspect", icon: "terminal-window" },
};

/** The keys the shell itself takes for an item (`keyAction` in `Shell.tsx`); Chrome's own aren't promised. */
function keysOf(id: string, platform: Platform): string | null {
  if (id === "find") return shortcutLabel(platform, "F");
  // ⌥-click opens a link in a Glance (patch 0015).
  if (id === "openLinkInGlance") return platform === "dashi" || platform === "mac" ? "⌥ click" : "Alt+click";
  return null;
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
    const words = WORDS[item.id];
    out.push({
      kind: "chrome",
      id: item.id,
      label: words?.label ?? item.label,
      icon: words?.icon ?? null,
      keys: keysOf(item.id, platform),
      enabled: item.enabled,
    });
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

function isChrome(entry: MenuEntry | undefined, id: string): boolean {
  return entry?.kind === "chrome" && entry.id === id;
}

/** No line first, last, or twice in a row. */
function tidy(entries: MenuEntry[]): MenuEntry[] {
  const out: MenuEntry[] = [];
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
