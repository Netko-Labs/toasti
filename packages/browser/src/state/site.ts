/**
 * The page's site, for the site controls (docs/bridge.md, "Site controls"): what Chrome answered
 * to `site` (the connection, what the site may do) and `siteData` (its cookies and data), kept per
 * tab, and how the address shows a tab's zoom and lock. Pure: the shell keeps a `Sites` and feeds
 * it Chrome's messages (`bridge/site.ts`).
 */
import type { Security, SiteData, SiteInfo } from "../bridge/protocol.ts";
import { tabId } from "./engine-tabs.ts";
import type { Tab } from "./types.ts";

/** What Chrome said about one tab's site; `data` comes a moment after `info`, and is gone once the page's site changes. */
export interface SiteView {
  info: SiteInfo;
  data: SiteData | null;
}

/** By the shell's tab id. */
export type Sites = ReadonlyMap<string, SiteView>;

/** `sites` with Chrome's message in: `site` replaces the tab's view (keeping data for the same site), `siteData` fills it in. */
export function applySite(sites: Sites, message: SiteInfo | SiteData): Sites {
  const id = tabId(message.tab);
  const next = new Map(sites);
  const was = sites.get(id);
  if (message.type === "site") {
    next.set(id, { info: message, data: was && was.data?.site === message.site ? was.data : null });
    return next;
  }
  // Data for a site the tab has left is stale.
  if (!was || was.info.site !== message.site) return sites;
  next.set(id, { ...was, data: message });
  return next;
}

/** Forget tabs that are gone. */
export function keepSites(sites: Sites, open: ReadonlySet<string>): Sites {
  if ([...sites.keys()].every((id) => open.has(id))) return sites;
  return new Map([...sites].filter(([id]) => open.has(id)));
}

/** The address's zoom badge: `110%` when the page isn't at 100 %, else null. */
export function zoomBadge(tab: Tab | null | undefined): string | null {
  const zoom = tab?.zoom;
  return zoom === undefined || zoom === 100 ? null : `${zoom}%`;
}

/** The address's lock: what it says of the shown page's connection (null for Toasti's own pages and local ones). */
export function securityLabel(security: Security | undefined): string | null {
  switch (security) {
    case "secure":
      return "Connection is secure";
    case "insecure":
      return "Not secure";
    case "dangerous":
      return "Dangerous site";
    default:
      return null;
  }
}

/** A size in bytes, as the site controls say it ("2.4 MB"). */
export function formatBytes(bytes: number): string {
  if (bytes < 1000) return `${bytes} B`;
  const units = ["kB", "MB", "GB", "TB"];
  let value = bytes / 1000;
  let unit = 0;
  // On what it would print, so 999,999 bytes is "1.0 MB", not "1000 kB".
  while (Math.round(value) >= 1000 && unit < units.length - 1) {
    value /= 1000;
    unit++;
  }
  return `${value < 10 ? value.toFixed(1) : Math.round(value)} ${units[unit]}`;
}
