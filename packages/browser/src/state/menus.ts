/**
 * The context menus' words, icons and keys (the Menus board). Chrome sends
 * its page, link and image menus by item id (docs/bridge.md, "Popups and
 * dialogs"); the shell names them in its own words, adds what it does itself
 * (a clean link of the page, the zoom row), and keeps the items in Chrome's
 * groups. Pure, so it is tested without drawing.
 *
 * Left out, for want of a command that works: Print (no print path in the
 * bridge), Search for this image (no image search), and on links Open in
 * Glance, Open in split, Open in Space, Copy clean link and Save link as
 * (Chrome's menu request doesn't carry the link's address, and split view
 * and Glance are still changing on the engine's side).
 */
import type { MenuItem } from "../bridge/protocol.ts";
import { shortcutLabel, type Platform } from "../platform.ts";
import type { IconName } from "../shell/icons.tsx";

/** One row of a context menu, or a line between groups. */
export type MenuEntry =
  | { kind: "chrome"; id: string; label: string; icon: IconName | null; keys: string | null; enabled: boolean }
  | { kind: "cleanLink" }
  | { kind: "zoom" }
  | { kind: "line" };

const WORDS: Record<string, { label: string; icon: IconName }> = {
  openLinkInNewTab: { label: "Open in new tab", icon: "plus" },
  copyLink: { label: "Copy link", icon: "copy" },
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
  return id === "find" ? shortcutLabel(platform, "F") : null;
}

/**
 * A context menu as drawn: Chrome's items in the shell's words, and on the
 * page's own menu (the one with Reload) a clean link of the page before
 * Save page, and the zoom row in its own group before View source.
 */
export function menuEntries(
  items: readonly MenuItem[],
  platform: Platform,
  extras: { cleanLink: boolean; zoom: boolean },
): MenuEntry[] {
  const page = items.some((item) => "id" in item && item.id === "reload");
  const out: MenuEntry[] = [];
  let linked = false;
  let zoomed = false;
  for (const item of items) {
    if ("separator" in item) {
      out.push({ kind: "line" });
      continue;
    }
    if (page && extras.cleanLink && !linked && (item.id === "savePage" || item.id === "find")) {
      out.push({ kind: "cleanLink" });
      linked = true;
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
