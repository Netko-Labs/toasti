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
  /** Its options (`chrome-extension://…`), while it is on and has some. */
  optionsPage?: string;
  /** Off because Chrome updated it and the update asks for more: turning it on asks the person. */
  newPermissions: boolean;
  /** Installed from the Chrome Web Store (Chrome keeps it updated from there). */
  fromWebStore: boolean;
}

/**
 * What happened lately that the person may want to hear, newest first: an extension added, one
 * that couldn't be, and Chrome's own updates (it updates extensions by itself every few hours,
 * without asking, unless an update asks for more: then `newPermissions`).
 */
export type ExtensionNews =
  | { kind: "installed"; id: string; name: string }
  | { kind: "failed"; message: string }
  | { kind: "updated"; id: string; name: string; from: string; to: string };

/** The most news kept. */
export const NEWS_KEPT = 20;

/** What Chrome asks the person before an extension runs with more, or goes (`extensionInstall`). */
export type ExtensionPromptKind = "install" | "reEnable" | "permissions" | "external" | "remote" | "repair" | "remove";
const PROMPT_KINDS: readonly string[] = ["install", "reEnable", "permissions", "external", "remote", "repair", "remove"];

/** One thing the extension may do, in Chrome's words, with its details ("Read your history"). */
export interface ExtensionPermission {
  text: string;
  details: string[];
}

/**
 * Chrome asks: add this extension (or turn it back on, or let it have more)? Answered in the
 * request dialog with `accept: true` or `false`; nothing is chosen for the person.
 */
export interface ExtensionInstallRequest {
  type: "extensionInstall";
  id: number;
  tab: number;
  kind: ExtensionPromptKind;
  /** Its id, and name and version; empty for a bundle. */
  extension: string;
  name: string;
  version: string;
  /** Its icon as a `data:image/png` URL (`faviconFile` writes one for `<Image>`), or empty. */
  icon: string;
  /** It comes from the Chrome Web Store. */
  webStore: boolean;
  /** What it may do; empty when it asks for nothing special. */
  permissions: ExtensionPermission[];
  /** With `remove`, the name of the extension that asked for it. */
  by?: string;
}

/** An extension's popup, open over the page it was opened on (macOS), in points. */
export interface ExtensionPopup {
  extension: string;
  tab: number;
  width: number;
  height: number;
}

/** Chrome's `extensionInstall` request, or null when it isn't one Toasti can show. */
export function parseExtensionInstall(value: Record<string, unknown>, id: number, tab: number): ExtensionInstallRequest | null {
  if (!PROMPT_KINDS.includes(value.kind as string) || !Array.isArray(value.permissions)) return null;
  const permissions = value.permissions.filter(isRecord).map((permission) => ({
    text: str(permission.text),
    details: Array.isArray(permission.details) ? permission.details.filter((line): line is string => typeof line === "string") : [],
  }));
  return {
    type: "extensionInstall",
    id,
    tab,
    kind: value.kind as ExtensionPromptKind,
    extension: str(value.extension),
    name: str(value.name),
    version: str(value.version),
    icon: str(value.icon).startsWith("data:image/png;base64,") ? str(value.icon) : "",
    webStore: value.webStore === true,
    permissions: permissions.filter((permission) => permission.text !== ""),
    ...(str(value.by) ? { by: str(value.by) } : {}),
  };
}

/** The request dialog's words for it: its question and its button. */
export function installWords(request: ExtensionInstallRequest): { title: string; accept: string } {
  const name = request.name ? `“${request.name}”` : "these extensions";
  switch (request.kind) {
    case "install":
      return { title: `Add ${name}?`, accept: "Add extension" };
    case "reEnable":
      return { title: `Turn ${name} back on?`, accept: "Turn on" };
    case "permissions":
      return { title: `${name} asks for more`, accept: "Allow" };
    case "external":
      return { title: `Another program added ${name}`, accept: "Turn on" };
    case "remote":
      return { title: `Add ${name} from your other device?`, accept: "Add extension" };
    case "repair":
      return { title: `Repair ${name}?`, accept: "Repair" };
    case "remove":
      return { title: `Remove ${name}?`, accept: "Remove" };
  }
}

export interface ExtensionsState {
  extensions: ExtensionInfo[];
  developerMode: boolean;
  /** The last "Load unpacked": its folder, and the extension it made or why it failed. */
  loaded?: { path: string; id: string; error: string };
  /** Added, not added, updated: newest first, at most `NEWS_KEPT`. */
  news?: ExtensionNews[];
}

const SITE_ACCESS: readonly SiteAccess[] = ["none", "onClick", "onSpecificSites", "onAllSites"];
const str = (value: unknown): string => (typeof value === "string" ? value : "");
const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null;

function parseExtension(value: unknown): ExtensionInfo | null {
  if (!isRecord(value) || typeof value.id !== "string" || value.id === "") return null;
  const access = SITE_ACCESS.includes(value.siteAccess as SiteAccess) ? (value.siteAccess as SiteAccess) : "none";
  const action = isRecord(value.action) ? { title: str(value.action.title) } : undefined;
  const optionsPage = str(value.optionsPage);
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
    ...(optionsPage.startsWith(`chrome-extension://${value.id}/`) ? { optionsPage } : {}),
    newPermissions: value.newPermissions === true,
    fromWebStore: value.fromWebStore === true,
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
