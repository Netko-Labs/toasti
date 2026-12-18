/**
 * Folders and files for the shell's own chooser (Settings › Downloads, Load
 * unpacked, and Chrome's file dialogs, docs/bridge.md "Files"): Metal draws
 * every chooser, so the shell lists them itself. Hidden ones (a leading dot)
 * are left out, as the desktop's file manager does.
 */
import { readdirSync, statSync } from "node:fs";
import { basename, dirname, join } from "node:path";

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

/** The files in `folder` a chooser offers: those with one of `extensions` (no dot, any case), or all for null. */
export function filesIn(folder: string, extensions: readonly string[] | null): string[] {
  const wanted = extensions?.map((e) => e.toLowerCase().replace(/^\./, ""));
  try {
    return readdirSync(folder, { withFileTypes: true })
      .filter((entry) => !entry.name.startsWith("."))
      .filter((entry) => {
        if (entry.isFile()) return true;
        if (!entry.isSymbolicLink()) return false;
        try {
          return statSync(join(folder, entry.name)).isFile();
        } catch {
          return false;
        }
      })
      .map((entry) => entry.name)
      .filter((name) => !wanted || wanted.some((extension) => name.toLowerCase().endsWith(`.${extension}`)))
      .sort((a, b) => a.localeCompare(b, undefined, { sensitivity: "base", numeric: true }));
  } catch {
    return [];
  }
}

/** Whether `path` is a folder there is. */
export function isFolder(path: string): boolean {
  try {
    return statSync(path).isDirectory();
  } catch {
    return false;
  }
}

/**
 * Where a chooser opens and the name it suggests, from the path Chrome gives: a folder opens
 * there; a file's folder opens with its name (a save's suggestion); nothing, or a folder that
 * isn't there, opens home.
 */
export function chooserStart(path: string, home: string): { folder: string; name: string } {
  if (!path.startsWith("/")) return { folder: home, name: path.includes("/") ? "" : path };
  if (isFolder(path)) return { folder: path, name: "" };
  const folder = dirname(path);
  return { folder: isFolder(folder) ? folder : home, name: basename(path) };
}

/** A name for a file to save: one part, no way up, not empty. */
export function saveName(name: string): string | null {
  const trimmed = name.trim();
  return trimmed === "" || trimmed === "." || trimmed === ".." || trimmed.includes("/") ? null : trimmed;
}
