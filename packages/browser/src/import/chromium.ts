/**
 * The Chromium family (Chrome, Chromium, Brave, Vivaldi, Edge, Helium, and
 * Arc's own profile): bookmarks (`Bookmarks`, JSON) and how many pages are
 * in history (`History`, SQLite, read from a copy: the browser locks it).
 *
 * Not read: pinned tabs and tab groups, which live only in the binary
 * session files (`Sessions/Session_*`, SNSS), whose format changes with
 * Chromium and isn't documented. Saved tab groups sync through Google, not
 * through a file.
 */
import type { Database } from "bun:sqlite";
import { emptyImport, type BrowserKind, type Imported, type ImportedBookmark, importableUrl, titleOr } from "./types.ts";

type Json = Record<string, unknown>;

function obj(value: unknown): Json | null {
  return typeof value === "object" && value !== null && !Array.isArray(value) ? (value as Json) : null;
}

/** The roots as a person sees them, in this order; `synced` is the phone's. */
const ROOTS: [string, string][] = [
  ["bookmark_bar", "Bookmarks bar"],
  ["other", "Other bookmarks"],
  ["synced", "Mobile bookmarks"],
];

/** `Bookmarks`: every web address, with the folders it is in. */
export function readChromiumBookmarks(text: string): ImportedBookmark[] {
  let data: Json | null;
  try {
    data = obj(JSON.parse(text));
  } catch {
    return [];
  }
  const roots = obj(data?.roots);
  const out: ImportedBookmark[] = [];
  const walk = (node: Json, path: string[]): void => {
    if (node.type === "url") {
      if (importableUrl(node.url)) out.push({ title: titleOr(node.name, node.url), url: node.url, path });
      return;
    }
    const children = Array.isArray(node.children) ? node.children : [];
    for (const child of children) {
      const c = obj(child);
      if (!c) continue;
      walk(c, c.type === "folder" ? [...path, titleOr(c.name, "Folder")] : path);
    }
  };
  for (const [key, name] of ROOTS) {
    const root = obj(roots?.[key]);
    if (root) walk(root, [name]);
  }
  return out;
}

/** Pages in `History` a person would see (Chrome hides some, such as subframes'). */
export function chromiumHistoryCount(db: Database): number {
  const row = db.query("SELECT COUNT(*) AS n FROM urls WHERE hidden = 0").get() as { n: number } | null;
  return row?.n ?? 0;
}

/** One profile's files, already read (`profile.ts` copies `History` before it is opened). */
export function readChromium(browser: BrowserKind, files: { bookmarks?: string; history?: Database }): Imported {
  const out = emptyImport(browser);
  if (files.bookmarks !== undefined) out.bookmarks = readChromiumBookmarks(files.bookmarks);
  if (files.history) {
    try {
      out.history = chromiumHistoryCount(files.history);
    } catch {
      out.notes.push("History could not be read.");
    }
  }
  out.notes.push("Pinned tabs and tab groups are in Chromium's session files, which aren't read.");
  return out;
}
