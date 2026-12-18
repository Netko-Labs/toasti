/**
 * Reads the profile the person picked: the files `find.ts` saw, handed to
 * the pure readers. A browser locks its SQLite files while it runs, so each
 * is copied (with its write-ahead log) into a private temporary folder,
 * read there and deleted. Nothing of the browser's is ever written.
 */
import { Database } from "bun:sqlite";
import { copyFileSync, existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { readArc } from "./arc.ts";
import { readChromium } from "./chromium.ts";
import type { FoundProfile } from "./find.ts";
import { decodeMozLz4, firefoxHistoryCount, firefoxHistoryPages, readFirefoxBookmarks, readFirefoxSession, readZenTables } from "./firefox.ts";
import { readSafari } from "./safari.ts";
import { emptyImport, type Imported } from "./types.ts";

function readText(path: string): string | undefined {
  try {
    return readFileSync(path, "utf8");
  } catch {
    return undefined;
  }
}

/** Opens a copy of a SQLite file, runs `use` on it and deletes the copy; undefined when it can't. */
function withCopy<T>(path: string, use: (db: Database) => T): T | undefined {
  if (!existsSync(path)) return undefined;
  const dir = mkdtempSync(join(tmpdir(), "toasti-import-"));
  try {
    const copy = join(dir, "db.sqlite");
    copyFileSync(path, copy);
    if (existsSync(`${path}-wal`)) copyFileSync(`${path}-wal`, `${copy}-wal`);
    const db = new Database(copy);
    try {
      return use(db);
    } finally {
      db.close();
    }
  } catch {
    return undefined;
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

/** The newest of a Firefox profile's session files, unpacked. */
function firefoxSession(dir: string, zen: boolean): string | undefined {
  const files = [
    ...(zen ? [join(dir, "zen-sessions.jsonlz4")] : []),
    join(dir, "sessionstore-backups", "recovery.jsonlz4"),
    join(dir, "sessionstore.jsonlz4"),
  ];
  for (const file of files) {
    if (!existsSync(file)) continue;
    const bytes = decodeMozLz4(new Uint8Array(readFileSync(file)));
    if (bytes) return new TextDecoder().decode(bytes);
  }
  return undefined;
}

export function readProfile(found: FoundProfile): Imported {
  switch (found.browser) {
    case "safari":
      return readSafari();
    case "arc": {
      const text = found.sidebar ? readText(found.sidebar) : undefined;
      const arc = text === undefined ? { ...emptyImport("arc"), notes: ["Arc's StorableSidebar.json could not be read."] } : readArc(text);
      if (found.dir === "") return arc;
      const profile = readChromiumProfile(found);
      return { ...arc, bookmarks: profile.bookmarks, history: profile.history, ...(profile.historyPages ? { historyPages: profile.historyPages } : {}) };
    }
    case "firefox":
    case "zen": {
      const zen = found.browser === "zen";
      const session = firefoxSession(found.dir, zen);
      const out = session === undefined ? emptyImport(found.browser) : readFirefoxSession(found.browser, session);
      const places = withCopy(join(found.dir, "places.sqlite"), (db) => ({
        bookmarks: readFirefoxBookmarks(db),
        history: firefoxHistoryCount(db),
        historyPages: firefoxHistoryPages(db),
        zen: zen && out.spaces.length === 0 ? readZenTables(db) : null,
      }));
      if (!places) return { ...out, notes: [...out.notes, "places.sqlite could not be read."] };
      return {
        ...out,
        bookmarks: places.bookmarks,
        history: places.history,
        historyPages: places.historyPages,
        ...(places.zen && places.zen.spaces.length > 0 ? { spaces: places.zen.spaces, favorites: places.zen.favorites } : {}),
      };
    }
    default:
      return readChromiumProfile(found);
  }
}

function readChromiumProfile(found: FoundProfile): Imported {
  const bookmarks = readText(join(found.dir, "Bookmarks"));
  let out: Imported | undefined;
  withCopy(join(found.dir, "History"), (db) => {
    out = readChromium(found.browser, { ...(bookmarks !== undefined ? { bookmarks } : {}), history: db });
  });
  return out ?? readChromium(found.browser, bookmarks !== undefined ? { bookmarks } : {});
}
