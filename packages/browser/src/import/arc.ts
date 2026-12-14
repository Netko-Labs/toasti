/**
 * Arc's sidebar (`StorableSidebar.json`): its Spaces with their icons and
 * colours, each Space's pinned tabs and folders, and the Favorites (Arc's
 * "top apps"). Arc keeps it beside its Chromium profile (`User Data`), whose
 * history `chromium.ts` reads.
 *
 * The file is two flat lists, `spaces` and `items`, each written as
 * alternating ids and objects (`["id", {…}, "id", {…}]`). A Space names its
 * containers (`containerIDs`: `"pinned", id, "unpinned", id`), and items
 * hang under them by `parentID`/`childrenIds`: a tab (`data.tab`), a folder
 * (`data.list`), or something Toasti doesn't hold (a split, an easel, a
 * note), which is skipped and noted.
 */
import { emptyImport, type Imported, type ImportedFolder, type ImportedSpace, type ImportedTab, importableUrl, type Rgb, titleOr } from "./types.ts";

type Json = Record<string, unknown>;

function obj(value: unknown): Json | null {
  return typeof value === "object" && value !== null && !Array.isArray(value) ? (value as Json) : null;
}

/** The objects of an alternating `["id", {…}, …]` list (or a plain list of objects). */
function objects(list: unknown): Json[] {
  return Array.isArray(list) ? list.map(obj).filter((value): value is Json => value !== null) : [];
}

/** The sidebar's container that holds the Spaces and the items. */
function mainContainer(data: Json): Json | null {
  const sidebar = obj(data.sidebar);
  const containers = Array.isArray(sidebar?.containers) ? sidebar.containers : [];
  for (const container of containers) {
    const c = obj(container);
    if (c && Array.isArray(c.spaces) && Array.isArray(c.items)) return c;
  }
  return null;
}

/** The id after `label` in a Space's `containerIDs`. */
function containerId(ids: unknown, label: string): string | null {
  if (!Array.isArray(ids)) return null;
  const at = ids.indexOf(label);
  const id = at === -1 ? undefined : ids[at + 1];
  return typeof id === "string" ? id : null;
}

/** Arc's colour channels are 0–1 floats (extended sRGB may stray past them). */
function rgbOf(value: unknown): Rgb | null {
  const c = obj(value);
  if (!c || typeof c.red !== "number" || typeof c.green !== "number" || typeof c.blue !== "number") return null;
  const to255 = (n: number) => Math.round(Math.max(0, Math.min(1, n)) * 255);
  return { r: to255(c.red), g: to255(c.green), b: to255(c.blue) };
}

/** The first colour found in a theme, depth first: its palette's mid tone when there is one. */
function themeColor(theme: unknown, depth = 0): Rgb | null {
  const t = obj(theme);
  if (!t || depth > 12) return null;
  const mid = rgbOf(obj(t.primaryColorPalette)?.midTone);
  if (mid) return mid;
  const own = rgbOf(t);
  if (own) return own;
  for (const value of Object.values(t)) {
    const found = Array.isArray(value)
      ? value.map((v) => themeColor(v, depth + 1)).find((v) => v !== null) ?? null
      : themeColor(value, depth + 1);
    if (found) return found;
  }
  return null;
}

/** Arc's icon: a symbol's name, or an emoji. */
function iconOf(info: Json | null): string | null {
  const type = obj(info?.iconType);
  if (!type) return null;
  if (typeof type.icon === "string") return type.icon;
  if (typeof type.emoji_v2 === "string") return type.emoji_v2;
  if (typeof type.emoji === "number" && Number.isInteger(type.emoji) && type.emoji >= 0 && type.emoji <= 0x10ffff) {
    return String.fromCodePoint(type.emoji);
  }
  return null;
}

export function readArc(text: string): Imported {
  const out = emptyImport("arc");
  let data: Json | null;
  try {
    data = obj(JSON.parse(text));
  } catch {
    out.notes.push("StorableSidebar.json is not JSON.");
    return out;
  }
  const main = data ? mainContainer(data) : null;
  if (!main) {
    out.notes.push("StorableSidebar.json has no Spaces.");
    return out;
  }
  const items = new Map<string, Json>();
  for (const item of objects(main.items)) if (typeof item.id === "string") items.set(item.id, item);
  const skipped = new Map<string, number>();
  const skip = (kind: string) => skipped.set(kind, (skipped.get(kind) ?? 0) + 1);

  const children = (id: string): Json[] => {
    const parent = items.get(id);
    const ids = Array.isArray(parent?.childrenIds) ? parent.childrenIds : [];
    return ids.map((child) => (typeof child === "string" ? items.get(child) : undefined)).filter((c): c is Json => c !== undefined);
  };
  const tabOf = (item: Json): ImportedTab | null => {
    const tab = obj(obj(item.data)?.tab);
    if (!tab) return null;
    const url = tab.savedURL;
    if (!importableUrl(url)) {
      skip("pages that aren't web addresses");
      return null;
    }
    const own = typeof item.title === "string" && item.title.trim() !== "" ? item.title.trim() : null;
    return { title: titleOr(tab.savedTitle ?? own, url), url, ...(own !== null ? { name: own } : {}) };
  };
  /** Every tab under a folder; its folders become folders of their own, named by their path. */
  const folderInto = (item: Json, path: string, into: ImportedFolder[]): void => {
    const folder: ImportedFolder = { name: path, tabs: [] };
    into.push(folder);
    for (const child of children(item.id as string)) {
      const data = obj(child.data);
      if (data?.list !== undefined) folderInto(child, `${path} › ${titleOr(child.title, "Folder")}`, into);
      else if (data?.tab !== undefined) {
        const tab = tabOf(child);
        if (tab) folder.tabs.push(tab);
      } else skip(kindOf(data));
    }
  };

  for (const space of objects(main.spaces)) {
    const pinnedId = containerId(space.containerIDs, "pinned");
    const unpinnedId = containerId(space.containerIDs, "unpinned");
    const info = obj(space.customInfo);
    const made: ImportedSpace = {
      name: typeof space.title === "string" && space.title.trim() !== "" ? space.title.trim() : "Space",
      icon: iconOf(info),
      color: themeColor(info?.windowTheme),
      pinned: [],
      folders: [],
      open: 0,
    };
    for (const item of pinnedId ? children(pinnedId) : []) {
      const data = obj(item.data);
      if (data?.list !== undefined) folderInto(item, titleOr(item.title, "Folder"), made.folders);
      else if (data?.tab !== undefined) {
        const tab = tabOf(item);
        if (tab) made.pinned.push(tab);
      } else skip(kindOf(data));
    }
    made.folders = made.folders.filter((folder) => folder.tabs.length > 0);
    made.open = unpinnedId ? countTabs(unpinnedId, children) : 0;
    out.spaces.push(made);
  }

  const seen = new Set<string>();
  for (const id of favoriteContainers(main, items)) {
    for (const item of children(id)) {
      const tab = tabOf(item);
      if (tab && !seen.has(tab.url)) {
        seen.add(tab.url);
        out.favorites.push(tab);
      }
    }
  }
  for (const [kind, count] of skipped) out.notes.push(`Arc: ${count} ${kind} skipped.`);
  return out;
}

function kindOf(data: Json | null): string {
  const key = data ? Object.keys(data)[0] : undefined;
  const names: Record<string, string> = { splitView: "split views", easel: "easels", arcDocument: "notes" };
  return (key && names[key]) ?? "items Toasti can't hold";
}

function countTabs(id: string, children: (id: string) => Json[]): number {
  return children(id).reduce((sum, item) => {
    const data = obj(item.data);
    if (data?.tab !== undefined) return sum + 1;
    return sum + (typeof item.id === "string" ? countTabs(item.id, children) : 0);
  }, 0);
}

/** The Favorites' containers: `topAppsContainerIDs` (`[{default: true}, id, …]`), else the items that say they are. */
function favoriteContainers(main: Json, items: Map<string, Json>): string[] {
  const listed = Array.isArray(main.topAppsContainerIDs)
    ? main.topAppsContainerIDs.filter((id): id is string => typeof id === "string")
    : [];
  if (listed.length > 0) return [...new Set(listed)];
  return [...items.values()]
    .filter((item) => obj(obj(obj(item.data)?.itemContainer)?.containerType)?.topApps !== undefined)
    .map((item) => item.id as string);
}
