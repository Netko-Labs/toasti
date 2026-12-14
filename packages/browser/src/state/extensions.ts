/**
 * Extensions for the Extensions page (docs/bridge.md, "Extensions"): Chrome's extensions as it
 * sends them after every change, and what the shell asks of them. Pure.
 */

/** Where an extension may run: it asks for no sites, on a click, on the sites in `sites`, or on all. */
export type SiteAccess = "none" | "onClick" | "onSpecificSites" | "onAllSites";

export interface ExtensionInfo {
  id: string;
  name: string;
  description: string;
  version: string;
  /** Its icon's file (absolute), for `<Image>`; empty when it has none. */
  icon: string;
  enabled: boolean;
  /** Loaded from a folder in developer mode (`path`), not installed. */
  unpacked: boolean;
  path: string;
  /** A policy may keep it on, or installed. */
  canDisable: boolean;
  canRemove: boolean;
  siteAccess: SiteAccess;
  /** The sites it was granted, as match patterns ("https://bread.example/*"), with `onSpecificSites`. */
  sites: string[];
  /** Whether the person may change its site access. */
  siteAccessChangeable: boolean;
  /** Its toolbar button, when it has one: what it says on hover. */
  action?: { title: string };
}

export interface ExtensionsState {
  extensions: ExtensionInfo[];
  developerMode: boolean;
  /** The last "Load unpacked": its folder, and the extension it made or why it failed. */
  loaded?: { path: string; id: string; error: string };
}

const SITE_ACCESS: readonly SiteAccess[] = ["none", "onClick", "onSpecificSites", "onAllSites"];
const str = (value: unknown): string => (typeof value === "string" ? value : "");
const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null;

function parseExtension(value: unknown): ExtensionInfo | null {
  if (!isRecord(value) || typeof value.id !== "string" || value.id === "") return null;
  const access = SITE_ACCESS.includes(value.siteAccess as SiteAccess) ? (value.siteAccess as SiteAccess) : "none";
  const action = isRecord(value.action) ? { title: str(value.action.title) } : undefined;
  return {
    id: value.id,
    name: str(value.name),
    description: str(value.description),
    version: str(value.version),
    icon: str(value.icon).startsWith("/") ? str(value.icon) : "",
    enabled: value.enabled === true,
    unpacked: value.unpacked === true,
    path: str(value.path),
    canDisable: value.canDisable === true,
    canRemove: value.canRemove === true,
    siteAccess: access,
    sites: Array.isArray(value.sites) ? value.sites.filter((site): site is string => typeof site === "string") : [],
    siteAccessChangeable: value.siteAccessChangeable === true,
    ...(action ? { action } : {}),
  };
}

/** Chrome's `extensions` message, or null when it isn't one. */
export function parseExtensions(value: Record<string, unknown>): { extensions: ExtensionInfo[]; developerMode: boolean } | null {
  if (!Array.isArray(value.extensions)) return null;
  return {
    extensions: value.extensions.map(parseExtension).filter((extension) => extension !== null),
    developerMode: value.developerMode === true,
  };
}

/** The list as the page shows it: by name, the ones that are on first. */
export function sortedExtensions(extensions: readonly ExtensionInfo[]): ExtensionInfo[] {
  return [...extensions].sort((a, b) => Number(b.enabled) - Number(a.enabled) || a.name.localeCompare(b.name));
}

/** The site of `url` as a match pattern the extension's `sites` would list ("https://bread.example/*"). */
export function sitePattern(url: string): string | null {
  try {
    const { protocol, host } = new URL(url);
    return protocol === "http:" || protocol === "https:" ? `${protocol}//${host}/*` : null;
  } catch {
    return null;
  }
}
