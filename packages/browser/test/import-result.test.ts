import { describe, expect, test } from "bun:test";
import { importLibrary } from "../src/bridge/commands.ts";
import { parseEngineLine } from "../src/bridge/protocol.ts";
import { emptyImport, type HistoryPage, type Imported } from "../src/import/types.ts";
import { importResult } from "../src/state/import-result.ts";
import { reduce } from "../src/state/reduce.ts";
import { stubState } from "../src/state/stub.ts";
import type { Action, BrowserState } from "../src/state/types.ts";

const DAY = 24 * 60 * 60 * 1000;
const pages = (count: number, days: number): HistoryPage[] =>
  Array.from({ length: count }, (_, i) => ({ url: `https://a.example/${days}/${i}`, title: "", visits: 1, typed: 0, last: Date.now() - days * DAY }));
const helium: Imported = {
  ...emptyImport("helium"),
  bookmarks: [{ title: "Flour", url: "https://flour.example/", path: [] }, { title: "Rye", url: "https://rye.example/", path: [] }],
  historyPages: [...pages(1200, 1), ...pages(30, 200)],
};
const ALL = { spaces: true, tabs: true, favorites: true };
const run = (...actions: Action[]): BrowserState => actions.reduce(reduce, stubState());
const said = (state: BrowserState) => state.lastImport && importResult(state.lastImport);
const kept = (what: "bookmarks" | "history", count: number, request = 4): Action => ({ type: "importKept", request, what, kept: count });
const apply: Action = { type: "importApply", data: helium, picks: ALL, request: 4 };

describe("what an import says when it is done", () => {
  test("bookmarks and history count once Chromium says it kept them", () => {
    expect(said(run(apply))).toEqual({ title: "Bringing your things along", lines: ["Bringing bookmarks and history from Helium…"] });
    expect(said(run(apply, kept("bookmarks", 2)))).toEqual({
      title: "Bringing your things along",
      lines: ["Brought 2 bookmarks from Helium.", "Bringing history from Helium…"],
    });
    expect(said(run(apply, kept("bookmarks", 2), kept("history", 1200)))).toEqual({
      title: "Your things are here",
      lines: ["Brought 2 bookmarks and 1,200 pages of history from Helium.", "30 older pages stayed behind: Toasti keeps 90 days of history."],
    });
  });

  test("what couldn't be kept is said", () => {
    expect(said(run(apply, kept("bookmarks", 0), kept("history", 700)))?.lines).toEqual([
      "Brought 700 pages of history from Helium.",
      "Toasti couldn't keep 2 bookmarks.",
      "Toasti couldn't keep 500 pages of history.",
      "30 older pages stayed behind: Toasti keeps 90 days of history.",
    ]);
    expect(said(run(apply, kept("bookmarks", 0), kept("history", 0)))?.title).toBe("Some things stayed behind");
  });

  test("an engine that doesn't answer isn't waited for, and what was switched off isn't said", () => {
    const { request: _, ...unasked } = { ...apply };
    expect(said(run(unasked))?.lines[0]).toBe("Brought 2 bookmarks and 1,200 pages of history from Helium.");
    expect(said(run({ ...unasked, picks: { ...ALL, bookmarks: false, history: false } }))?.lines).toEqual(["Everything from Helium was here already."]);
  });

  test("an answer to an import that was undone, or to another one, changes nothing", () => {
    const undone = run(apply, { type: "undoImport" });
    expect(reduce(undone, kept("history", 5)).lastImport).toBeNull();
    const state = run(apply);
    expect(reduce(state, kept("history", 5, 3)).lastImport).toEqual(state.lastImport);
  });

  test("the request goes with both, and Chromium's answers are read", () => {
    expect(importLibrary(helium, ALL, 4).map((command) => ("request" in command ? command.request : null))).toEqual([4, 4]);
    expect(parseEngineLine('{"type":"historyImported","request":4,"added":12}')).toEqual({ type: "historyImported", request: 4, added: 12 });
    expect(parseEngineLine('{"type":"bookmarkAdded","request":4,"id":"9","added":2}')).toEqual({ type: "bookmarkAdded", request: 4, id: "9", added: 2 });
    expect(parseEngineLine('{"type":"bookmarkAdded","request":4,"id":"9"}')).toEqual({ type: "bookmarkAdded", request: 4, id: "9" });
    expect(parseEngineLine('{"type":"historyImported"}')).toBeNull();
  });
});
