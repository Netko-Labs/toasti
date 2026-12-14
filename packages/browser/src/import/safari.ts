/**
 * Safari is macOS only (`~/Library/Safari/Bookmarks.plist`, `History.db`,
 * and its tab groups in `~/Library/Containers/com.apple.Safari/Data/
 * Library/Safari/SafariTabs.db`), and Toasti doesn't run on macOS yet. Not
 * read: Safari's files need Full Disk Access, asked for when the macOS
 * build exists. This stub says so.
 */
import { emptyImport, type Imported } from "./types.ts";

export function readSafari(): Imported {
  const out = emptyImport("safari");
  out.notes.push("Safari is read on macOS only, which Toasti doesn't run on yet.");
  return out;
}
