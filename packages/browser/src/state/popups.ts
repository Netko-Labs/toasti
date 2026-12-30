/**
 * Whose popup is up, and when it ends (`docs/bridge.md`, "Popups and dialogs"). Chrome's popups (a
 * page's menu, a `<select>`'s list, a date, time or colour picker) belong to the tab and the embed
 * they came from: each is placed from that embed's painted bounds, and ends when its page stops
 * showing (another tab or Space, a Glance over it, the split undone), navigates, crashes or closes,
 * when the window loses the keyboard, and when a newer one comes. One popup is up at a time, the
 * shell's own menus included; dialogs, logins and permission sheets keep their queue. Pure.
 */
import type { MenuItem, ShellRequest } from "../bridge/protocol.ts";
import type { Overlay } from "./types.ts";

/** A request that is a popup: anchored to a place in its page, and put away by a press elsewhere. */
export type PopupRequest = Extract<ShellRequest, { type: "menu" | "select" | "picker" }>;

export const isPopup = (request: ShellRequest): request is PopupRequest =>
  request.type === "menu" || request.type === "select" || request.type === "picker";

/** A painted box, in window pixels. */
export interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

/**
 * The pages showing, by the shell's tab id, each with its embed's painted box. Only what can take
 * input is here: under a Glance, the Glance alone.
 */
export type Owners = ReadonlyMap<string, Box>;

/** What the shell knows of a request's tab, for whether its popup still belongs. */
export interface OwnerTab {
  url: string;
  crashed?: unknown;
}

/**
 * A message from Chrome into the requests: a dismissal takes one away, a popup replaces every
 * older popup (`replaced`, to answer as dismissed: a newer press won), a passkey's next step takes the
 * last one's place, and anything else waits its turn.
 */
export function arrive(
  requests: readonly ShellRequest[],
  message: ShellRequest | { type: "dismiss"; id: number },
): { requests: ShellRequest[]; replaced: number[] } {
  if (message.type === "dismiss") return { requests: requests.filter((r) => r.id !== message.id), replaced: [] };
  if (message.type === "passkey" && requests.some((r) => r.id === message.id)) {
    return { requests: requests.map((r) => (r.id === message.id ? message : r)), replaced: [] };
  }
  if (!isPopup(message)) return { requests: [...requests, message], replaced: [] };
  const replaced = requests.filter(isPopup).map((r) => r.id);
  return { requests: [...requests.filter((r) => !isPopup(r)), message], replaced };
}

/**
 * A showing menu's new rows (`menuUpdate`: spelling suggestions, a row Chrome enables once it knows):
 * they replace its rows; an update for a menu no longer here changes nothing (the same list back).
 */
export function updateMenu(requests: readonly ShellRequest[], update: { id: number; items: MenuItem[] }): readonly ShellRequest[] {
  const at = requests.findIndex((r) => r.id === update.id && r.type === "menu");
  if (at < 0) return requests;
  return requests.map((r, i) => (i === at && r.type === "menu" ? { ...r, items: update.items } : r));
}

/**
 * The popups to end: their tab is gone, isn't showing (`owners`), crashed, or shows another
 * address than when the popup came (`opened`, by request id).
 */
export function stalePopups(
  requests: readonly ShellRequest[],
  owners: Owners,
  tabOf: (engineTab: number) => (OwnerTab & { id: string }) | undefined,
  opened: ReadonlyMap<number, string>,
): number[] {
  return requests.filter(isPopup).flatMap((request) => {
    const tab = tabOf(request.tab);
    if (!tab || !owners.has(tab.id) || tab.crashed) return [request.id];
    const url = opened.get(request.id);
    return url !== undefined && url !== tab.url ? [request.id] : [];
  });
}

/**
 * What is drawn: the popups whose page shows, and the sheets of a page that shows. A file dialog
 * and an extension's question show over whatever is shown: a download asks where to save with no
 * tab, and the Extensions page, which covers its tab, adds extensions too.
 */
export function shownRequests(
  requests: readonly ShellRequest[],
  owners: Owners,
  idOf: (engineTab: number) => string,
): ShellRequest[] {
  return requests.filter((r) => r.type === "file" || r.type === "extensionInstall" || owners.has(idOf(r.tab)));
}

/** A popup in window pixels: Chrome's place is its page's, from the top left of the embed it came from. */
export function inWindow<R extends PopupRequest>(request: R, owner: Box): R {
  return { ...request, x: request.x + owner.x, y: request.y + owner.y };
}

/** The shell's own menus and popovers: one of them or a page's popup is up, never both. */
export function isMenuOverlay(overlay: Overlay | null): boolean {
  switch (overlay?.kind) {
    case "spaces":
    case "tabMenu":
    case "pinMenu":
    case "folderMenu":
    case "spaceMenu":
    case "libraryMenu":
    case "sidebarMenu":
    case "addressMenu":
    case "siteControls":
    case "bookmarkMenu":
    case "readingMenu":
    case "extensionMenu":
      return true;
    default:
      return false;
  }
}

/** Two owner maps the same (boxes rounded to the pixel), so a layout that moved nothing changes nothing. */
export function sameOwners(a: Owners, b: Owners): boolean {
  if (a.size !== b.size) return false;
  for (const [id, box] of a) {
    const other = b.get(id);
    if (!other) return false;
    if ([box.x - other.x, box.y - other.y, box.width - other.width, box.height - other.height].some((d) => Math.abs(d) >= 0.5)) return false;
  }
  return true;
}
