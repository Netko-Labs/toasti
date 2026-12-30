/** Chromium's bookmarks and history over the real pipe, on a profile that lives as long as the test. */
import { mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";
import { startMacEngine } from "../src/bridge/mac-engine.ts";
import type { EngineCommand, HistoryEntry, LibraryMessage } from "../src/bridge/protocol.ts";
import type { HistoryPage } from "../src/import/types.ts";
import type { BookmarkTree } from "../src/state/bookmarks.ts";

const chrome = process.env.TOASTI_TEST_CHROMIUM;
const isNative = process.platform === "darwin" && !["iosurface", "jpeg"].includes(process.env.TOASTI_MAC_TRANSPORT ?? "");

/** Skips a test without a Chromium built with Toasti's pipe. */
export const hasEngine = isNative && chrome !== undefined;

const DAY = 24 * 60 * 60 * 1000;
const WAIT_MS = 30000;

export interface NativeLibrary {
  send(command: EngineCommand): void;
  tree(isDone?: (tree: BookmarkTree) => boolean): Promise<BookmarkTree>;
  /** Chromium's answer to an import. */
  imported(command: Extract<EngineCommand, { type: "bookmarkImport" | "historyImport" }>): Promise<LibraryMessage>;
  history(text?: string, max?: number, before?: number): Promise<{ entries: HistoryEntry[]; end: boolean }>;
  /** All of it, page by page as the History page asks. */
  everyPage(): Promise<HistoryEntry[]>;
  title(): string;
  exits: number[];
  stop(): Promise<void>;
}

export async function until<T>(read: () => T | undefined | false, what: string): Promise<T> {
  const deadline = Date.now() + WAIT_MS;
  while (Date.now() < deadline) {
    const value = read();
    if (value !== undefined && value !== false) return value;
    await Bun.sleep(20);
  }
  throw new Error(`Chromium never sent ${what}`);
}

export async function withProfile(run: (open: (url?: string) => Promise<NativeLibrary>) => Promise<void>): Promise<void> {
  if (!chrome) throw new Error("Set TOASTI_TEST_CHROMIUM");
  const profile = mkdtempSync("/tmp/toasti-library-");
  const opened: NativeLibrary[] = [];
  try {
    await run(async (url = "about:blank") => {
      const library = await open(chrome, join(profile, "profile"), url);
      opened.push(library);
      return library;
    });
  } finally {
    for (const library of opened) await library.stop();
    rmSync(profile, { recursive: true, force: true });
  }
}

async function open(binary: string, profile: string, url: string): Promise<NativeLibrary> {
  const engine = startMacEngine({ chrome: binary, profile, url, extraFlags: ["--use-mock-keychain"] });
  const answers: LibraryMessage[] = [];
  const exits: number[] = [];
  let latest: BookmarkTree | undefined;
  let title = "";
  let request = 0;
  engine.onExit((code) => exits.push(code));
  engine.onTabs((tabs) => { title = tabs.find((tab) => tab.active)?.title ?? ""; });
  engine.onLibrary((message) => {
    if (message.type === "bookmarks") latest = message.tree;
    else answers.push(message);
  });
  const history: NativeLibrary["history"] = async (text = "", max = 1000, before) => {
    const asked = ++request;
    engine.send({ type: "history", request: asked, text, max, ...(before ? { before } : {}) });
    return until(() => answers.find((message) => message.type === "historyResults" && message.request === asked), "historyResults") as never;
  };
  await until(() => latest, "bookmarks");
  return {
    send: engine.send,
    tree: (isDone = () => true) => until(() => latest && isDone(latest) && latest, "the bookmarks expected"),
    imported: (command) => {
      const asked = ++request;
      const type = command.type === "historyImport" ? "historyImported" : "bookmarkAdded";
      engine.send({ ...command, request: asked });
      return until(() => answers.find((message) => message.type === type && message.request === asked), type);
    },
    history,
    async everyPage() {
      const pages: HistoryEntry[] = [];
      for (;;) {
        const { entries, end } = await history("", 1000, pages.at(-1)?.time);
        pages.push(...entries);
        if (end || entries.length === 0) return pages;
      }
    },
    title: () => title,
    exits,
    stop: () => engine.stop(),
  };
}

/** `count` generated pages, newest first, a second apart, the last visited `days` ago. */
export function madeUpPages(count: number, make: (i: number) => { url: string; title: string }, days = 1): HistoryPage[] {
  const newest = Date.now() - days * DAY;
  return Array.from({ length: count }, (_, i) => ({ ...make(i), visits: 1 + (i % 5), typed: i % 2, last: newest - i * 1000 }));
}
