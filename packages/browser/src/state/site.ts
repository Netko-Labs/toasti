/**
 * The page's site, for the site controls (docs/bridge.md, "Site controls"): what Chrome answered
 * to `site` (the connection, what the site may do) and `siteData` (its cookies and data), kept per
 * tab, and how the address shows a tab's zoom and lock. Pure: the shell keeps a `Sites` and feeds
 * it Chrome's messages (`bridge/site.ts`).
 */
import type { Security, SiteData, SiteInfo, SitePermission, SiteSetting } from "../bridge/protocol.ts";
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

/** What the site controls call each kind, and its icon (Phosphor's names). */
const KINDS: Record<string, { label: string; icon: string }> = {
  location: { label: "Location", icon: "map-pin" },
  camera: { label: "Camera", icon: "camera" },
  microphone: { label: "Microphone", icon: "microphone" },
  notifications: { label: "Notifications", icon: "bell" },
  sound: { label: "Sound", icon: "speaker-high" },
  javascript: { label: "JavaScript", icon: "code" },
  images: { label: "Images", icon: "image" },
  popups: { label: "Pop-ups and redirects", icon: "arrow-square-out" },
  clipboard: { label: "Clipboard", icon: "copy" },
  automaticDownloads: { label: "Automatic downloads", icon: "download-simple" },
  windowManagement: { label: "Window management", icon: "columns" },
  localFonts: { label: "Fonts on this device", icon: "text-aa" },
  fileEditing: { label: "Editing files", icon: "file" },
  ads: { label: "Intrusive ads", icon: "warning" },
  backgroundSync: { label: "Background sync", icon: "arrows-clockwise" },
  sensors: { label: "Motion sensors", icon: "device-mobile" },
  midi: { label: "MIDI devices", icon: "piano-keys" },
  usb: { label: "USB devices", icon: "cpu" },
  hid: { label: "HID devices", icon: "keyboard" },
  serial: { label: "Serial ports", icon: "cpu" },
  bluetooth: { label: "Bluetooth devices", icon: "cpu" },
  keyboardLock: { label: "Keyboard lock", icon: "keyboard" },
  pointerLock: { label: "Pointer lock", icon: "arrows-in" },
  autoPictureInPicture: { label: "Picture in picture", icon: "picture-in-picture" },
  automaticFullscreen: { label: "Full screen", icon: "arrows-out" },
  localNetwork: { label: "Local network", icon: "globe" },
};

/** The kinds the site controls always list (the SiteControls board), in its order. */
export const MAIN_KINDS = ["location", "camera", "microphone", "notifications", "sound"] as const;

/** A kind's label and icon; one Chrome names that Toasti doesn't is spelled out from its name. */
export function kindLook(kind: string): { label: string; icon: string } {
  const known = KINDS[kind];
  if (known) return known;
  const words = kind.replace(/([A-Z])/g, " $1").toLowerCase();
  return { label: words.charAt(0).toUpperCase() + words.slice(1), icon: "sliders-horizontal" };
}

/** What a setting is called on its chip. */
export function settingLabel(setting: SiteSetting): string {
  return setting === "allow" ? "Allowed" : setting === "block" ? "Blocked" : "Ask";
}

/**
 * The permissions the site controls list: the main five (when Chrome lists them), then any other
 * the site has its own rule for. Pages with no web origin list none.
 */
export function shownPermissions(info: SiteInfo): SitePermission[] {
  const main = MAIN_KINDS.flatMap((kind) => info.permissions.filter((p) => p.kind === kind));
  const own = info.permissions.filter((p) => p.site && !(MAIN_KINDS as readonly string[]).includes(p.kind));
  return [...main, ...own];
}

/** The cookies-and-data line: "14 cookies · 2.1 MB", "Nothing stored", or "Counting…" before Chrome answers. */
export function siteDataLine(data: SiteData | null): string {
  if (!data) return "Counting…";
  if (data.cookies === 0 && data.bytes === 0) return "Nothing stored";
  const cookies = `${data.cookies} ${data.cookies === 1 ? "cookie" : "cookies"}`;
  return data.bytes > 0 ? `${cookies} · ${formatBytes(data.bytes)}` : cookies;
}

/** Whether the site controls open for this page: Chrome's web pages (http and https). */
export function hasSiteControls(tab: Tab | null | undefined): boolean {
  return !!tab && /^https?:/i.test(tab.url);
}

/** A stand-in answer for the stub's tabs (no Chrome), so the controls draw something real-looking. */
export function stubSiteView(tab: Tab): SiteView | null {
  if (!hasSiteControls(tab)) return null;
  let host = "";
  try {
    host = new URL(tab.url).hostname.replace(/^www\./, "");
  } catch {
    return null;
  }
  const secure = tab.url.startsWith("https:");
  const permission = (kind: string, setting: SiteSetting, site = false): SitePermission => ({
    kind,
    setting,
    site,
    managed: false,
    options: kind === "sound" ? ["allow", "block"] : ["ask", "allow", "block"],
  });
  return {
    info: {
      type: "site",
      tab: 0,
      url: tab.url,
      origin: new URL(tab.url).origin,
      site: host,
      connection: {
        level: secure ? "secure" : "insecure",
        reasons: secure ? [] : ["http"],
        protocol: secure ? "TLS 1.3" : "",
        certificate: null,
      },
      permissions: [
        permission("location", "ask"),
        permission("camera", "block", true),
        permission("microphone", "block", true),
        permission("notifications", "allow", true),
        permission("sound", "allow"),
      ],
    },
    data: { type: "siteData", tab: 0, site: host, cookies: 14, bytes: 2_100_000, entries: 2 },
  };
}
