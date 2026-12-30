import { describe, expect, test } from "bun:test";
import { historyParts, MacLibrary } from "../src/bridge/mac-library.ts";
import type { EngineCommand, LibraryMessage } from "../src/bridge/protocol.ts";
import type { HistoryPage } from "../src/import/types.ts";

const page = (i: number, title = `Page ${i}`): HistoryPage => ({ url: `https://a.example/${i}`, title, visits: 1, typed: 0, last: 1700000000000 + i });
const root = (id: string) => ({ id, title: "", added: 0, children: [] });
const TREE: LibraryMessage = { type: "bookmarks", tree: { bar: root("1"), other: root("2"), mobile: root("3") } };

/** A `MacLibrary` with a Chromium that only listens, unless `refuses`. */
function library(refuses = false) {
  const sent: EngineCommand[] = [];
  const heard: LibraryMessage[] = [];
  const mac = new MacLibrary((command) => {
    if (!refuses) sent.push(command);
    return !refuses;
  });
  mac.listen((message) => heard.push(message));
  const imports = () => sent.filter((command) => command.type === "historyImport");
  /** Chromium answers the part it got last. */
  const answer = (added: number) => mac.receive({ type: "historyImported", request: imports().at(-1)?.request ?? 0, added });
  return { mac, sent, heard, imports, answer };
}

test("a listener that comes later hears the bookmarks and the extensions as they are now", () => {
  const { mac } = library();
  const extensions = (developerMode: boolean): LibraryMessage => ({ type: "extensions", extensions: [], developerMode });
  mac.receive(extensions(false));
  mac.receive(TREE);
  mac.receive(extensions(true));
  mac.receive({ type: "extensionNews", news: { kind: "failed", message: "No." } });
  const late: LibraryMessage[] = [];
  mac.listen((message) => late.push(message));
  expect(late).toEqual([extensions(true), TREE]);
});

describe("an import's history in parts", () => {
  test("parts are measured in bytes, keep the order and lose nothing", () => {
    const pages = Array.from({ length: 5000 }, (_, i) => page(i, "履歴🍞".repeat(20)));
    const parts = historyParts(pages);
    expect(parts.length).toBeGreaterThan(2);
    expect(parts.flat()).toEqual(pages);
    for (const entries of parts) {
      const line = JSON.stringify({ type: "historyImport", from: "chromium", request: 1000000, entries });
      expect(Buffer.byteLength(line)).toBeLessThan(600 * 1024);
    }
    const huge = page(1, "x".repeat(2000));
    expect(historyParts([page(0), huge, page(2)], 1000)).toEqual([[page(0)], [huge], [page(2)]]);
    expect(historyParts([])).toEqual([]);
  });

  test("a part goes once the one before is answered, and the shell hears one sum", async () => {
    const { mac, heard, imports, answer } = library();
    const entries = Array.from({ length: 12000 }, (_, i) => page(i));
    expect(mac.take({ type: "historyImport", from: "helium", entries, request: 7 })).toBe(true);
    const parts = historyParts(entries).length;
    expect(parts).toBeGreaterThan(1);
    for (let part = 1; part <= parts; part++) {
      expect(imports()).toHaveLength(part);
      answer(imports().at(-1)?.entries.length ?? 0);
    }
    await Bun.sleep(0);
    expect(imports().flatMap((command) => command.entries)).toEqual(entries);
    expect(heard).toEqual([{ type: "historyImported", request: 7, added: entries.length }]);
  });

  test("Chromium going away halfway leaves the sum short", async () => {
    const { mac, heard, answer } = library();
    mac.take({ type: "historyImport", from: "helium", entries: Array.from({ length: 12000 }, (_, i) => page(i)), request: 7 });
    answer(100);
    mac.lost();
    await Bun.sleep(0);
    expect(heard).toEqual([{ type: "historyImported", request: 7, added: 100 }]);
  });

  test("quitting sends what is left without waiting", () => {
    const { mac, imports } = library();
    const entries = Array.from({ length: 12000 }, (_, i) => page(i));
    mac.take({ type: "historyImport", from: "helium", entries });
    mac.flush();
    expect(imports().flatMap((command) => command.entries)).toEqual(entries);
  });

  test("an import that can't be sent is answered after the shell knows of it", async () => {
    const { mac, heard } = library(true);
    mac.receive(TREE);
    heard.length = 0;
    mac.take({ type: "historyImport", from: "helium", entries: [page(1)], request: 1 });
    mac.take({ type: "bookmarkImport", title: "Imported", items: [], request: 2 });
    expect(heard).toEqual([]);
    await Bun.sleep(0);
    expect(heard).toEqual([
      { type: "historyImported", request: 1, added: 0 },
      { type: "bookmarkAdded", request: 2, id: "", added: 0 },
    ]);
  });
});

describe("bookmarks over the pipe", () => {
  const command: EngineCommand = { type: "bookmarkImport", title: "Imported", items: [], request: 3 };

  test("an import waits until Chromium has read its own", () => {
    const { mac, sent } = library();
    expect(mac.take(command)).toBe(true);
    expect(sent).toEqual([]);
    mac.receive(TREE);
    expect(sent).toEqual([command]);
  });

  test("an import Chromium never answered is answered when it goes", async () => {
    const { mac, heard } = library();
    mac.receive(TREE);
    mac.take(command);
    mac.lost();
    await Bun.sleep(0);
    expect(heard.at(-1)).toEqual({ type: "bookmarkAdded", request: 3, id: "", added: 0 });
  });

  test("an import while Chromium is gone is answered at once, and waits again once it starts", async () => {
    const { mac, sent, heard } = library();
    mac.receive(TREE);
    mac.lost();
    heard.length = 0;
    mac.take(command);
    await Bun.sleep(0);
    expect(heard).toEqual([{ type: "bookmarkAdded", request: 3, id: "", added: 0 }]);
    mac.started();
    mac.take({ ...command, request: 4 });
    expect(sent).toEqual([]);
    mac.receive(TREE);
    expect(sent).toEqual([{ ...command, request: 4 }]);
  });

  test("whoever listens late gets the tree, and other commands pass by", () => {
    const { mac } = library();
    mac.receive(TREE);
    const late: LibraryMessage[] = [];
    mac.listen((message) => late.push(message));
    expect(late).toEqual([TREE]);
    expect(mac.take({ type: "historyDelete", urls: [] })).toBe(false);
  });
});
