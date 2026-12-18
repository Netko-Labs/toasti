/**
 * The Firefox family (Firefox, Zen): bookmarks and how many pages are in
 * history (`places.sqlite`, read from a copy: the browser locks it), and the
 * session (`sessionstore.jsonlz4`, Zen's `zen-sessions.jsonlz4`): pinned tabs
 * and tab groups, and Zen's workspaces (Spaces, with icon and colour), their
 * pinned tabs and folders, and its Essentials (Favorites). Older Zen kept
 * its workspaces and pins in `places.sqlite` (`zen_workspaces`, `zen_pins`),
 * read when the session has none.
 */
import type { Database } from "bun:sqlite";
import {
  type BrowserKind,
  browserName,
  emptyImport,
  type HistoryPage,
  type Imported,
  type ImportedBookmark,
  type ImportedFolder,
  type ImportedSpace,
  type ImportedTab,
  importableUrl,
  MAX_HISTORY,
  type Rgb,
  titleOr,
} from "./types.ts";

type Json = Record<string, unknown>;

function obj(value: unknown): Json | null {
  return typeof value === "object" && value !== null && !Array.isArray(value) ? (value as Json) : null;
}
function list(value: unknown): Json[] {
  return Array.isArray(value) ? value.map(obj).filter((v): v is Json => v !== null) : [];
}

/** Mozilla's `mozLz40\0` files: an LZ4 block after the magic and the size it unpacks to. */
export function decodeMozLz4(bytes: Uint8Array): Uint8Array | null {
  const magic = "mozLz40\0";
  if (bytes.length < 12 || new TextDecoder().decode(bytes.subarray(0, 8)) !== magic) return null;
  const size = new DataView(bytes.buffer, bytes.byteOffset + 8, 4).getUint32(0, true);
  const out = new Uint8Array(size);
  let i = 12;
  let o = 0;
  while (i < bytes.length) {
    const token = bytes[i++] as number;
    let literals = token >> 4;
    if (literals === 15) {
      let more: number;
      do {
        more = bytes[i++] as number;
        literals += more;
      } while (more === 255 && i < bytes.length);
    }
    if (o + literals > size || i + literals > bytes.length) return null;
    out.set(bytes.subarray(i, i + literals), o);
    i += literals;
    o += literals;
    if (i >= bytes.length) break;
    const offset = (bytes[i] as number) | ((bytes[i + 1] as number) << 8);
    i += 2;
    if (offset === 0 || offset > o) return null;
    let length = (token & 15) + 4;
    if ((token & 15) === 15) {
      let more: number;
      do {
        more = bytes[i++] as number;
        length += more;
      } while (more === 255 && i < bytes.length);
    }
    if (o + length > size) return null;
    for (let k = 0; k < length; k++, o++) out[o] = out[o - offset] as number;
  }
  return o === size ? out : null;
}

/** Bookmarks under the menu, the toolbar and Other (tags and Firefox's own folders left out). */
export function readFirefoxBookmarks(db: Database): ImportedBookmark[] {
  const rows = db
    .query(
      `SELECT b.id, b.type, b.parent, b.title, b.guid, p.url FROM moz_bookmarks b
       LEFT JOIN moz_places p ON p.id = b.fk ORDER BY b.parent, b.position`,
    )
    .all() as { id: number; type: number; parent: number; title: string | null; guid: string; url: string | null }[];
  const roots: Record<string, string> = {
    "menu________": "Bookmarks menu",
    "toolbar_____": "Bookmarks toolbar",
    "unfiled_____": "Other bookmarks",
    "mobile______": "Mobile bookmarks",
  };
  const children = new Map<number, typeof rows>();
  for (const row of rows) children.set(row.parent, [...(children.get(row.parent) ?? []), row]);
  const out: ImportedBookmark[] = [];
  const walk = (id: number, path: string[], depth: number): void => {
    if (depth > 64) return;
    for (const row of children.get(id) ?? []) {
      if (row.type === 2) walk(row.id, [...path, titleOr(row.title, "Folder")], depth + 1);
      else if (row.type === 1 && importableUrl(row.url)) out.push({ title: titleOr(row.title, row.url), url: row.url, path });
    }
  };
  // Depth first, the roots in the order Firefox shows them; tags and its own folders are left out.
  for (const [guid, name] of Object.entries(roots)) {
    const root = rows.find((row) => row.guid === guid);
    if (root) walk(root.id, [name], 0);
  }
  return out;
}

/** The newest pages of `places.sqlite`: last visits in microseconds since 1970, `typed` 0 or 1. */
export function firefoxHistoryPages(db: Database, max = MAX_HISTORY): HistoryPage[] {
  // History is optional: a profile whose tables differ gives none, and the count still shows.
  let rows;
  try {
    rows = db
    .query("SELECT url, title, visit_count, typed, last_visit_date FROM moz_places WHERE visit_count > 0 AND hidden = 0 AND last_visit_date > 0 AND (url LIKE 'http://%' OR url LIKE 'https://%') ORDER BY last_visit_date DESC LIMIT ?")
    .all(max) as { url: string; title: string | null; visit_count: number; typed: number; last_visit_date: number }[];
  } catch {
    return [];
  }
  return rows
    .filter((row) => /^https?:/.test(row.url))
    .map((row) => ({
      url: row.url,
      title: row.title ?? "",
      visits: Math.max(1, row.visit_count),
      typed: row.typed > 0 ? 1 : 0,
      last: Math.round(row.last_visit_date / 1000),
    }));
}

export function firefoxHistoryCount(db: Database): number {
  const row = db.query("SELECT COUNT(*) AS n FROM moz_places WHERE visit_count > 0 AND hidden = 0").get() as { n: number } | null;
  return row?.n ?? 0;
}

/** A session tab's page: Zen's pinned page when it keeps one, else the entry it shows. */
function tabOf(tab: Json): ImportedTab | null {
  const pinned = obj(obj(tab._zenPinnedInitialState)?.entry);
  const entries = list(tab.entries);
  const index = typeof tab.index === "number" ? tab.index : entries.length;
  const entry = pinned ?? entries[Math.max(0, Math.min(entries.length, index) - 1)];
  if (!entry || !importableUrl(entry.url)) return null;
  const label = typeof tab.zenStaticLabel === "string" ? tab.zenStaticLabel : entry.title;
  return { title: titleOr(label, entry.url as string), url: entry.url as string };
}

/** Zen's theme colour: the first of its gradient's, `[r, g, b]`. */
function zenColor(space: Json): Rgb | null {
  const first = list(obj(space.theme)?.gradientColors)[0];
  const c = Array.isArray(first?.c) ? first.c : null;
  if (!c || c.length < 3 || !c.slice(0, 3).every((n) => typeof n === "number")) return null;
  const [r, g, b] = c as number[];
  return { r: r as number, g: g as number, b: b as number };
}

/**
 * A Firefox or Zen session (the JSON inside the `.jsonlz4`). Zen: each
 * workspace is a Space with its pinned tabs and folders, Essentials are
 * Favorites. Firefox: its pinned tabs and tab groups make one Space, named
 * after the browser.
 */
export function readFirefoxSession(browser: BrowserKind, text: string): Imported {
  const out = emptyImport(browser);
  let data: Json | null;
  try {
    data = obj(JSON.parse(text));
  } catch {
    out.notes.push("The session file is not JSON.");
    return out;
  }
  if (!data) return out;
  const windows = list(data.windows);
  const tabs = [...list(data.tabs), ...windows.flatMap((w) => list(w.tabs))];
  const groups = [...list(data.folders), ...list(data.groups), ...windows.flatMap((w) => [...list(w.groups), ...list(w.folders)])];
  const spaces = [...list(data.spaces), ...windows.flatMap((w) => list(w.spaces))];
  const groupNames = new Map<string, string>();
  for (const group of groups) if (typeof group.id === "string") groupNames.set(group.id, titleOr(group.name, "Folder"));

  const favorites = new Map<string, ImportedTab>();
  const fill = (space: ImportedSpace, member: (tab: Json) => boolean, foldersFor: (tab: Json) => boolean) => {
    const folders = new Map<string, ImportedFolder>();
    for (const tab of tabs) {
      if (!member(tab) || tab.zenEssential === true) continue;
      const made = tabOf(tab);
      if (!made) continue;
      const group = typeof tab.groupId === "string" ? groupNames.get(tab.groupId) : undefined;
      if (group !== undefined && foldersFor(tab)) {
        const folder = folders.get(tab.groupId as string) ?? { name: group, tabs: [] };
        folder.tabs.push(made);
        folders.set(tab.groupId as string, folder);
      } else if (tab.pinned === true) space.pinned.push(made);
      else space.open += 1;
    }
    space.folders = [...folders.values()];
  };
  for (const tab of tabs) {
    if (tab.zenEssential !== true) continue;
    const made = tabOf(tab);
    if (made && !favorites.has(made.url)) favorites.set(made.url, made);
  }

  if (spaces.length > 0) {
    const seen = new Set<string>();
    for (const space of spaces) {
      const id = typeof space.uuid === "string" ? space.uuid : null;
      if (id === null || seen.has(id)) continue;
      seen.add(id);
      const made: ImportedSpace = {
        name: titleOr(space.name, "Space"),
        icon: typeof space.icon === "string" && space.icon !== "" ? space.icon : null,
        color: zenColor(space),
        pinned: [],
        folders: [],
        open: 0,
      };
      // A Zen folder holds pinned tabs; a tab group of open tabs is a folder too.
      fill(made, (tab) => tab.zenWorkspace === id, () => true);
      out.spaces.push(made);
    }
  } else {
    const made: ImportedSpace = { name: browserName(browser), icon: null, color: null, pinned: [], folders: [], open: 0 };
    fill(made, () => true, () => true);
    if (made.pinned.length > 0 || made.folders.length > 0) out.spaces.push(made);
  }
  out.favorites = [...favorites.values()];
  return out;
}

/** Older Zen: workspaces and pins as tables in `places.sqlite`. */
export function readZenTables(db: Database): Pick<Imported, "spaces" | "favorites"> {
  const has = (name: string) => db.query("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?").get(name) !== null;
  if (!has("zen_workspaces")) return { spaces: [], favorites: [] };
  const workspaces = db.query("SELECT uuid, name, icon FROM zen_workspaces ORDER BY position").all() as {
    uuid: string;
    name: string | null;
    icon: string | null;
  }[];
  const pins = has("zen_pins")
    ? (db.query("SELECT uuid, title, url, workspace_uuid, is_essential, is_group, parent_uuid FROM zen_pins ORDER BY position").all() as {
        uuid: string;
        title: string | null;
        url: string | null;
        workspace_uuid: string | null;
        is_essential: number;
        is_group: number;
        parent_uuid: string | null;
      }[])
    : [];
  const groups = new Map(pins.filter((p) => p.is_group).map((p) => [p.uuid, titleOr(p.title, "Folder")]));
  const favorites: ImportedTab[] = [];
  const spaces = workspaces.map((w): ImportedSpace => {
    const space: ImportedSpace = { name: titleOr(w.name, "Space"), icon: w.icon || null, color: null, pinned: [], folders: [], open: 0 };
    const folders = new Map<string, ImportedFolder>();
    for (const pin of pins) {
      if (pin.is_group || pin.is_essential || pin.workspace_uuid !== w.uuid || !importableUrl(pin.url)) continue;
      const tab = { title: titleOr(pin.title, pin.url), url: pin.url };
      const group = pin.parent_uuid ? groups.get(pin.parent_uuid) : undefined;
      if (group !== undefined) {
        const folder = folders.get(pin.parent_uuid as string) ?? { name: group, tabs: [] };
        folder.tabs.push(tab);
        folders.set(pin.parent_uuid as string, folder);
      } else space.pinned.push(tab);
    }
    space.folders = [...folders.values()];
    return space;
  });
  for (const pin of pins) {
    if (pin.is_essential && importableUrl(pin.url)) favorites.push({ title: titleOr(pin.title, pin.url), url: pin.url });
  }
  return { spaces, favorites };
}
