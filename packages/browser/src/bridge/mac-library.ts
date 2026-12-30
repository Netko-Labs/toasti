/**
 * Bookmarks, history and extensions over Chromium's pipe on macOS (docs/bridge.md, "Bookmarks",
 * "History", "Extensions").
 * An import's history goes in parts, each answered before the next, so the tabs go on meanwhile.
 * The shell gets one answer for all of them, short when Chromium kept fewer or went away.
 */
import type { HistoryPage } from "../import/types.ts";
import type { EngineCommand, LibraryMessage } from "./protocol.ts";

type BookmarkImport = Extract<EngineCommand, { type: "bookmarkImport" }>;
type HistoryImport = Extract<EngineCommand, { type: "historyImport" }>;

/** The pages in one part, as JSON: half of what a line of the pipe holds. */
const PART_BYTES = 512 * 1024;

/** `entries` in their order, in parts of at most `max` bytes of UTF-8 (a longer page goes alone). */
export function historyParts(entries: readonly HistoryPage[], max = PART_BYTES): HistoryPage[][] {
  const parts: HistoryPage[][] = [];
  let part: HistoryPage[] = [];
  let size = 0;
  for (const entry of entries) {
    const bytes = Buffer.byteLength(JSON.stringify(entry)) + 1;
    if (part.length > 0 && size + bytes > max) {
      parts.push(part);
      part = [];
      size = 0;
    }
    part.push(entry);
    size += bytes;
  }
  return part.length > 0 ? [...parts, part] : parts;
}

interface Running {
  command: HistoryImport;
  parts: HistoryPage[][];
  added: number;
}

export class MacLibrary {
  #listeners = new Set<(message: LibraryMessage) => void>();
  /** The bookmarks and the extensions, as Chromium sent them last: for a listener that comes later. */
  #latest = new Map<"bookmarks" | "extensions", LibraryMessage>();
  /** Chromium has read its bookmarks. It refuses an import before that. */
  #isLoaded = false;
  /** Chromium went and nobody has started it again. */
  #isGone = false;
  #held: BookmarkImport[] = [];
  /** Bookmark imports Chromium hasn't answered. */
  #asked = new Set<number>();
  #running: Running[] = [];
  /** The part sent last: its request, which only this class sees. */
  #part = 0;

  /** `send` says whether Chromium got the command. */
  constructor(private readonly send: (command: EngineCommand) => boolean) {}

  listen(listener: (message: LibraryMessage) => void): () => void {
    this.#listeners.add(listener);
    for (const message of this.#latest.values()) listener(message);
    return () => { this.#listeners.delete(listener); };
  }

  /** False for a command that isn't an import: it goes to Chromium as it is. */
  take(command: EngineCommand): boolean {
    if (command.type === "bookmarkImport") {
      if (this.#isGone) this.#refuse(command.request);
      else if (this.#isLoaded) this.#importBookmarks(command);
      else this.#held.push(command);
      return true;
    }
    if (command.type !== "historyImport") return false;
    this.#running.push({ command, parts: historyParts(command.entries), added: 0 });
    if (this.#running.length === 1) this.#next();
    return true;
  }

  receive(message: LibraryMessage): void {
    if (message.type === "historyImported") {
      const [running] = this.#running;
      if (!running || message.request !== this.#part) return;
      running.added += message.added;
      return this.#next();
    }
    if (message.type === "bookmarkAdded") this.#asked.delete(message.request);
    if (message.type === "bookmarks" || message.type === "extensions") this.#latest.set(message.type, message);
    if (message.type === "bookmarks") this.#isLoaded = true;
    this.#emit(message);
    if (this.#isLoaded) for (const command of this.#held.splice(0)) this.#importBookmarks(command);
  }

  /** Before Chromium quits: the parts still to go, without waiting for their answers. */
  flush(): void {
    for (const { command, parts } of this.#running) {
      for (const entries of parts.splice(0)) this.send({ ...command, entries, request: ++this.#part });
    }
  }

  /** A Chromium is starting: an import may wait for it again. */
  started(): void {
    this.#isGone = false;
  }

  /** Chromium went: what it hadn't answered counts as not kept. */
  lost(): void {
    this.#isGone = true;
    this.#isLoaded = false;
    for (const command of this.#held.splice(0)) this.#refuse(command.request);
    for (const request of this.#asked) this.#refuse(request);
    this.#asked.clear();
    for (const running of this.#running.splice(0)) this.#finish(running);
  }

  #emit(message: LibraryMessage): void {
    for (const listener of this.#listeners) listener(message);
  }

  /** This class's own answer: after `send` returns, as Chromium's come, so the shell knows of the import. */
  #answer(message: LibraryMessage): void {
    queueMicrotask(() => this.#emit(message));
  }

  #importBookmarks(command: BookmarkImport): void {
    if (!this.send(command)) return this.#refuse(command.request);
    if (command.request !== undefined) this.#asked.add(command.request);
  }

  #refuse(request: number | undefined): void {
    console.error("toasti: Chromium didn't keep the imported bookmarks");
    if (request !== undefined) this.#answer({ type: "bookmarkAdded", request, id: "", added: 0 });
  }

  #next(): void {
    for (let running = this.#running[0]; running; running = this.#running[0]) {
      const entries = running.parts.shift();
      if (!entries) {
        this.#running.shift();
        this.#finish(running);
      } else if (this.send({ ...running.command, entries, request: ++this.#part })) return;
    }
  }

  #finish({ command, added }: Running): void {
    if (added < command.entries.length) console.error(`toasti: Chromium kept ${added} of ${command.entries.length} imported pages`);
    if (command.request !== undefined) this.#answer({ type: "historyImported", request: command.request, added });
  }
}
