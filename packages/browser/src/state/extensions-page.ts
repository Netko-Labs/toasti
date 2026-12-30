/**
 * The Extensions page (`toasti:extensions`, the canvas's Extensions board), read from Chrome's
 * extensions: what each card's site-access pill says, the choices its menu offers, the search,
 * and the pinned ones the site controls show. Pure; `shell/ExtensionsPage.tsx` draws these.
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

/** The pinned extensions the site controls show: still there, on, with a button, in the order pinned. */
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

/** Where an extension's popup goes: the page area's top corner on the address's side, inside the area. */
export function popupCorner(area: Box, popup: Size, side: "left" | "right"): { left: number; top: number } {
  const inset = Math.max(0, Math.min(EDGE, (area.width - popup.width) / 2));
  return {
    left: side === "left" ? area.x + inset : area.x + area.width - popup.width - inset,
    top: area.y + Math.max(0, Math.min(EDGE, (area.height - popup.height) / 2)),
  };
}
