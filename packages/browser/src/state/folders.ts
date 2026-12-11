/**
 * Folders for the shell's own folder picker (Settings › Downloads): Metal
 * draws every chooser, so the shell lists folders itself. Hidden folders
 * (a leading dot) are left out, as the desktop's file manager does.
 */
import { readdirSync, statSync } from "node:fs";
import { dirname, join } from "node:path";

/** The folders in `folder`, sorted as a person reads them; empty when it can't be read. */
export function subfolders(folder: string): string[] {
  try {
    return readdirSync(folder, { withFileTypes: true })
      .filter((entry) => !entry.name.startsWith("."))
      .filter((entry) => {
        if (entry.isDirectory()) return true;
        if (!entry.isSymbolicLink()) return false;
        try {
          return statSync(join(folder, entry.name)).isDirectory();
        } catch {
          return false;
        }
      })
      .map((entry) => entry.name)
      .sort((a, b) => a.localeCompare(b, undefined, { sensitivity: "base", numeric: true }));
  } catch {
    return [];
  }
}

/** The folder above, or null at the top. */
export function parentFolder(folder: string): string | null {
  const up = dirname(folder);
  return up === folder ? null : up;
}

/** A path as the person reads it: the home folder as `~`. */
export function homeShort(path: string, home: string): string {
  if (path === home) return "~";
  return path.startsWith(`${home}/`) ? `~${path.slice(home.length)}` : path;
}
