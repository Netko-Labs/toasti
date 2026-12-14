/**
 * Bookmarks for the Library (docs/bridge.md, "Bookmarks"): Chrome's bookmark model, as Chrome
 * sends it whole after every change (whoever made it), and what the shell asks of it. Pure: the
 * tree, reading it (find, search, where a page is bookmarked) and the import's tree.
 */
import type { ImportedBookmark } from "../import/types.ts";

/** A bookmark (`url`) or a folder (`children`). Ids are Chrome's, as strings. */
export interface Bookmark {
  id: string;
  title: string;
  url?: string;
  /** When it was added, ms since the epoch. */
  added: number;
  children?: Bookmark[];
}

/** Chrome's three folders that are always there: the bookmarks bar, other bookmarks, and mobile ones. */
export interface BookmarkTree {
  bar: Bookmark;
  other: Bookmark;
  mobile: Bookmark;
}

/** Where a bookmark or folder is: its folder, and its place in it. */
export interface BookmarkPlace {
  parent: Bookmark;
  index: number;
}

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null;

function parseNode(value: unknown, depth: number): Bookmark | null {
  if (!isRecord(value) || typeof value.id !== "string" || depth > 64) return null;
  const node: Bookmark = {
    id: value.id,
    title: typeof value.title === "string" ? value.title : "",
    added: typeof value.added === "number" && Number.isFinite(value.added) ? value.added : 0,
  };
  if (Array.isArray(value.children)) {
    node.children = value.children.map((child) => parseNode(child, depth + 1)).filter((child) => child !== null);
  } else if (typeof value.url === "string") {
    node.url = value.url;
  } else {
    return null;
  }
  return node;
}

/** Chrome's `bookmarks` message as the tree, or null when it isn't one. */
export function parseBookmarks(value: Record<string, unknown>): BookmarkTree | null {
  const [bar, other, mobile] = [value.bar, value.other, value.mobile].map((root) => parseNode(root, 0));
  if (!bar?.children || !other?.children || !mobile?.children) return null;
  return { bar, other, mobile };
}

/** Every bookmark and folder, depth first, in each folder's order. */
export function* walkBookmarks(tree: BookmarkTree): Generator<{ node: Bookmark; path: Bookmark[] }> {
  function* walk(node: Bookmark, path: Bookmark[]): Generator<{ node: Bookmark; path: Bookmark[] }> {
    yield { node, path };
    for (const child of node.children ?? []) yield* walk(child, [...path, node]);
  }
  for (const root of [tree.bar, tree.other, tree.mobile]) yield* walk(root, []);
}

export function findBookmark(tree: BookmarkTree, id: string): Bookmark | null {
  for (const { node } of walkBookmarks(tree)) if (node.id === id) return node;
  return null;
}

/** Where `id` is: its folder and index; null for a root or one not there. */
export function placeOf(tree: BookmarkTree, id: string): BookmarkPlace | null {
  for (const { node } of walkBookmarks(tree)) {
    const index = node.children?.findIndex((child) => child.id === id) ?? -1;
    if (index >= 0) return { parent: node, index };
  }
  return null;
}

/** The bookmarks of `url` (it may be bookmarked in several folders). */
export function bookmarksOf(tree: BookmarkTree | undefined, url: string): Bookmark[] {
  if (!tree || url === "") return [];
  const found: Bookmark[] = [];
  for (const { node } of walkBookmarks(tree)) if (node.url === url) found.push(node);
  return found;
}

/** Whether `folder` is `id` or inside it: a folder can't move into itself. */
export function isInside(tree: BookmarkTree, folder: string, id: string): boolean {
  for (const { node, path } of walkBookmarks(tree)) {
    if (node.id === folder) return node.id === id || path.some((above) => above.id === id);
  }
  return false;
}

/**
 * The bookmarks (not folders) whose title or address has every word of `text`, case aside, each
 * with the folders it is in (the Library's search). Newest first; all of them for empty text.
 */
export function searchBookmarks(tree: BookmarkTree, text: string, max = 200): { bookmark: Bookmark; folders: string[] }[] {
  const words = text.toLowerCase().split(/\s+/).filter(Boolean);
  const found: { bookmark: Bookmark; folders: string[] }[] = [];
  for (const { node, path } of walkBookmarks(tree)) {
    if (node.url === undefined) continue;
    const haystack = `${node.title} ${node.url}`.toLowerCase();
    if (words.every((word) => haystack.includes(word))) found.push({ bookmark: node, folders: path.map((folder) => folder.title) });
  }
  return found.sort((a, b) => b.bookmark.added - a.bookmark.added).slice(0, max);
}

/** An import's bookmarks as `bookmarkImport` takes them: `{title, url}` or `{title, children}`. */
export interface BookmarkItem {
  title: string;
  url?: string;
  children?: BookmarkItem[];
  added?: number;
}

/** An import's bookmarks (each with the folders it is in) as a tree Chrome takes, in their order. */
export function bookmarkItems(bookmarks: readonly ImportedBookmark[]): BookmarkItem[] {
  const root: BookmarkItem[] = [];
  for (const bookmark of bookmarks) {
    let level = root;
    for (const name of bookmark.path) {
      let folder = level.find((item) => item.children && item.title === name);
      if (!folder) {
        folder = { title: name, children: [] };
        level.push(folder);
      }
      level = folder.children as BookmarkItem[];
    }
    level.push({ title: bookmark.title, url: bookmark.url });
  }
  return root;
}

/** How many bookmarks (not folders) an import's tree holds. */
export function countItems(items: readonly BookmarkItem[]): number {
  return items.reduce((sum, item) => sum + (item.children ? countItems(item.children) : 1), 0);
}
