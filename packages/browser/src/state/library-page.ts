/**
 * The Library page (`toasti:library`, the canvas's Library board), read from Chrome's bookmarks:
 * the folders down its left side with their counts, what a folder shows, and where a bookmark
 * may move to. Pure; the page (`shell/LibraryPage.tsx`) draws these.
 */
import { type Bookmark, type BookmarkTree, findBookmark, placeOf, searchBookmarks } from "./bookmarks.ts";
import { canMoveInto } from "./library.ts";

/** A folder in the Library's list: indented by `depth`, with how many bookmarks it holds, all the way down. */
export interface FolderEntry {
  id: string;
  title: string;
  depth: number;
  count: number;
}

/** "All bookmarks": every bookmark, newest first, whatever folder it is in. */
export const ALL_BOOKMARKS = "all";
/** "Read later": Chrome's reading list, last in the folders' list (`openPage` section "readLater"). */
export const READ_LATER = "readLater";

/** How many bookmarks (not folders) `node` holds, all the way down. */
export function bookmarkCount(node: Bookmark): number {
  if (node.url !== undefined) return 1;
  return (node.children ?? []).reduce((sum, child) => sum + bookmarkCount(child), 0);
}

export function totalBookmarks(tree: BookmarkTree): number {
  return bookmarkCount(tree.bar) + bookmarkCount(tree.other) + bookmarkCount(tree.mobile);
}

/**
 * The folders, in Chrome's order: other bookmarks always (where new ones go), the bookmarks bar
 * and mobile ones only when they hold something (Toasti draws no bar), each with its folders under it.
 */
export function folderList(tree: BookmarkTree): FolderEntry[] {
  const list: FolderEntry[] = [];
  const walk = (node: Bookmark, depth: number): void => {
    list.push({ id: node.id, title: node.title || "Folder", depth, count: bookmarkCount(node) });
    for (const child of node.children ?? []) if (child.children) walk(child, depth + 1);
  };
  for (const root of [tree.bar, tree.other, tree.mobile]) {
    if (root === tree.other || (root.children ?? []).length > 0) walk(root, 0);
  }
  return list;
}

/** What a folder shows: its folders first, then its bookmarks, each in Chrome's order. */
export function folderContents(tree: BookmarkTree, id: string): { folders: Bookmark[]; bookmarks: Bookmark[] } {
  const folder = findBookmark(tree, id);
  const children = folder?.children ?? [];
  return { folders: children.filter((child) => child.children), bookmarks: children.filter((child) => child.url !== undefined) };
}

/** A bookmark as a card or a row shows it, with the folders it is in (for All bookmarks and a search). */
export interface ShownBookmark {
  bookmark: Bookmark;
  folders: string[];
}

/**
 * What the page lists for `folder` and the search `text`: a search looks through every folder;
 * All bookmarks is every bookmark, newest first; a folder is its own.
 */
export function shownBookmarks(tree: BookmarkTree, folder: string, text: string): { folders: Bookmark[]; bookmarks: ShownBookmark[] } {
  if (text.trim() !== "" || folder === ALL_BOOKMARKS) return { folders: [], bookmarks: searchBookmarks(tree, text, 2000) };
  const contents = folderContents(tree, folder);
  return { folders: contents.folders, bookmarks: contents.bookmarks.map((bookmark) => ({ bookmark, folders: [] })) };
}

/** The folders `id` may move to: not where it is, not itself or inside itself. */
export function moveTargets(tree: BookmarkTree, id: string): FolderEntry[] {
  const here = placeOf(tree, id)?.parent.id;
  return folderList(tree).filter((folder) => folder.id !== here && canMoveInto(tree, id, folder.id));
}

/** The name of the folder `id` is in, as the "Bookmarked" card says it. */
export function folderNameOf(tree: BookmarkTree, id: string): string {
  return placeOf(tree, id)?.parent.title ?? "";
}

/** The site a bookmark is on, as its card's second line. */
export function siteOf(url: string): string {
  try {
    const { host, protocol } = new URL(url);
    return host || protocol.replace(/:$/, "");
  } catch {
    return url;
  }
}

/**
 * Where a bookmark dragged onto `target` in `folder` goes, as `moveBookmark`'s `index`: before it, or
 * after it with `after`. Chrome's index counts the folder's children as they are before the move
 * (`BookmarkModel::Move`), mixing folders and bookmarks as Chrome orders them. Null when it would
 * stay where it is, or either isn't in the folder.
 */
export function reorderIndex(tree: BookmarkTree, folder: string, id: string, target: string, after: boolean): number | null {
  const children = findBookmark(tree, folder)?.children;
  if (!children || id === target) return null;
  const from = children.findIndex((child) => child.id === id);
  const at = children.findIndex((child) => child.id === target);
  if (from < 0 || at < 0) return null;
  const index = after ? at + 1 : at;
  return index === from || index === from + 1 ? null : index;
}
