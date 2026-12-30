/**
 * The Extensions page (`toasti:extensions`, the canvas's Extensions board), read from Chrome's
 * extensions: what each card's site-access pill says, the choices its menu offers, the search,
 * and the pinned ones in the sidebar. Pure; `shell/ExtensionsPage.tsx` and `shell/ExtensionRow.tsx` draw these.
 */
import { type ExtensionInfo, type SiteAccess, sortedExtensions } from "./extensions.ts";
import { EDGE, type Box, type Size } from "./place.ts";

/** A match pattern's site, as people read it ("https://bread.example/*" → "bread.example"). */
export function siteOfPattern(pattern: string): string {
  const match = /^(?:\*|https?):\/\/([^/]+)/.exec(pattern);
  return match ? (match[1] as string).replace(/^\*\./, "") : pattern;
}

/** The pill's words: where it runs, or Off while it is off. */
export function accessLabel(extension: ExtensionInfo): string {
  if (!extension.enabled) return "Off";
  switch (extension.siteAccess) {
    case "none":
      return "No site access";
    case "onClick":
      return "When clicked";
    case "onAllSites":
      return "On all sites";
    case "onSpecificSites": {
      const [only] = extension.sites;
      if (extension.sites.length === 1 && only) return `On ${siteOfPattern(only)}`;
      return extension.sites.length === 0 ? "On no sites yet" : `On ${extension.sites.length} sites`;
    }
  }
}

/** Whether its pill opens the menu: on, asking for sites, and the person may change it. */
export const accessChangeable = (extension: ExtensionInfo): boolean =>
  extension.enabled && extension.siteAccess !== "none" && extension.siteAccessChangeable;

/** The site-access menu's choices: on a click, on the sites it was granted (when it has some), on all sites. */
export function accessChoices(extension: ExtensionInfo): { access: Exclude<SiteAccess, "none">; label: string }[] {
  return [
    { access: "onClick", label: "When clicked" },
    ...(extension.sites.length > 0 ? [{ access: "onSpecificSites" as const, label: `On ${extension.sites.length === 1 ? siteOfPattern(extension.sites[0] as string) : `${extension.sites.length} sites`}` }] : []),
    { access: "onAllSites", label: "On all sites" },
  ];
}

/** The page's list: on first, by name; with `text`, those whose name or description has every word of it. */
export function shownExtensions(extensions: readonly ExtensionInfo[], text: string): ExtensionInfo[] {
  const words = text.toLowerCase().split(/\s+/).filter(Boolean);
  return sortedExtensions(extensions).filter((extension) => {
    const haystack = `${extension.name} ${extension.description}`.toLowerCase();
    return words.every((word) => haystack.includes(word));
  });
}

/** The pinned extensions the sidebar shows: still there, on, with a button, in the order pinned. */
export function pinnedButtons(extensions: readonly ExtensionInfo[], pinned: readonly string[]): ExtensionInfo[] {
  return pinned.flatMap((id) => {
    const extension = extensions.find((each) => each.id === id);
    return extension?.enabled && extension.action ? [extension] : [];
  });
}

/** The pinned list with `id` pinned (at its end) or not. */
export function pinToggled(pinned: readonly string[], id: string): string[] {
  return pinned.includes(id) ? pinned.filter((each) => each !== id) : [...pinned, id];
}

/** The pinned list with `id` moved before `before`, or to its end. The pinned ones not shown keep their places. */
export function pinMoved(pinned: readonly string[], id: string, before: string | null): string[] {
  const rest = pinned.filter((each) => each !== id);
  const at = before === null ? -1 : rest.indexOf(before);
  return at < 0 ? [...rest, id] : [...rest.slice(0, at), id, ...rest.slice(at)];
}

/** What a floating sidebar leaves of the page area: it covers `sidebar` px from the window's edge on its side. */
export function areaBeside(area: Box, side: "left" | "right", sidebar: number, windowWidth: number): Box {
  const start = side === "left" ? Math.max(area.x, sidebar) : area.x;
  const end = Math.min(area.x + area.width, side === "right" ? windowWidth - sidebar : windowWidth);
  return { ...area, x: start, width: Math.max(0, end - start) };
}

/**
 * Where an extension's popup goes: the page area's edge on the sidebar's side, inside the area,
 * its top at `level` (its button's), or in the area's corner when its button isn't shown.
 */
export function popupCorner(area: Box, popup: Size, side: "left" | "right", level?: number): { left: number; top: number } {
  const across = Math.max(0, Math.min(EDGE, (area.width - popup.width) / 2));
  const down = Math.max(0, Math.min(EDGE, (area.height - popup.height) / 2));
  const lowest = Math.max(area.y + down, area.y + area.height - popup.height - down);
  return {
    left: side === "left" ? area.x + across : area.x + area.width - popup.width - across,
    top: Math.min(lowest, Math.max(area.y + down, level ?? 0)),
  };
}
