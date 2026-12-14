import { describe, expect, test } from "bun:test";
import { engineCommands, importLibrary } from "../src/bridge/commands.ts";
import { parseEngineLine } from "../src/bridge/protocol.ts";
import { type BookmarkTree, bookmarkItems, countItems, placeOf, searchBookmarks } from "../src/state/bookmarks.ts";
import { commandItems } from "../src/state/commands.ts";
import { emptyImport } from "../src/import/types.ts";
import { canMoveInto } from "../src/state/library.ts";
import { activeTab, reduce } from "../src/state/reduce.ts";
import { stubState } from "../src/state/stub.ts";
import type { BrowserState } from "../src/state/types.ts";

const line = {
  type: "bookmarks",
  bar: { id: "1", title: "Bookmarks bar", children: [{ id: "4", title: "Recipes", added: 1, children: [{ id: "6", title: "Rye loaf", url: "https://rye.example/loaf", added: 3 }] }] },
  other: { id: "2", title: "Other bookmarks", children: [{ id: "5", title: "Flour", url: "https://flour.example/", added: 5 }] },
  mobile: { id: "3", title: "Mobile bookmarks", children: [] },
};

function tree(): BookmarkTree {
  const message = parseEngineLine(JSON.stringify(line));
  if (message?.type !== "bookmarks") throw new Error("not bookmarks");
  return message.tree;
}

function withShown(url: string): BrowserState {
  const state = reduce(stubState(), { type: "engineBookmarks", tree: tree() });
  const shown = activeTab(state);
  if (!shown) throw new Error("no tab");
  return { ...state, spaces: state.spaces.map((space) => ({ ...space, tabs: space.tabs.map((tab) => (tab.id === shown.id ? { ...tab, url, title: "Page" } : tab)) })) };
}

const open = (state: BrowserState): BrowserState => ({ ...state, command: { query: "bookmark", selected: 0, newTab: false, address: false, mode: "go" } });

describe("bookmarks", () => {
  test("Chrome's tree is read, searched and walked", () => {
    const bookmarks = tree();
    expect(searchBookmarks(bookmarks, "").map((hit) => hit.bookmark.title)).toEqual(["Flour", "Rye loaf"]);
    expect(searchBookmarks(bookmarks, "RYE example")).toEqual([{ bookmark: expect.objectContaining({ id: "6" }), folders: ["Bookmarks bar", "Recipes"] }]);
    expect(placeOf(bookmarks, "6")?.parent.id).toBe("4");
    expect(parseEngineLine(JSON.stringify({ ...line, mobile: undefined }))).toBeNull();
  });

  test("a folder never moves into itself, and Chrome's own folders stay", () => {
    const bookmarks = tree();
    expect(canMoveInto(bookmarks, "4", "2")).toBe(true);
    expect(canMoveInto(bookmarks, "4", "4")).toBe(false);
    expect(canMoveInto(bookmarks, "6", "5")).toBe(false);
    expect(canMoveInto(bookmarks, "1", "2")).toBe(false);
    const state = reduce(stubState(), { type: "engineBookmarks", tree: bookmarks });
    expect(engineCommands(state, { type: "moveBookmark", id: "4", parent: "2", index: 0 })).toEqual([{ type: "bookmarkMove", id: "4", parent: "2", index: 0 }]);
    expect(engineCommands(state, { type: "moveBookmark", id: "1", parent: "2" })).toEqual([]);
    expect(engineCommands(state, { type: "removeBookmark", id: "2" })).toEqual([]);
    expect(engineCommands(state, { type: "removeBookmark", id: "6" })).toEqual([{ type: "bookmarkRemove", id: "6" }]);
    expect(engineCommands(state, { type: "addBookmark", title: "Bread" })).toEqual([{ type: "bookmarkAdd", parent: "2", title: "Bread" }]);
    expect(engineCommands(state, { type: "editBookmark", id: "6", title: "Rye" })).toEqual([{ type: "bookmarkEdit", id: "6", title: "Rye" }]);
  });

  test("the command bar bookmarks the shown page, edits it or removes it", () => {
    const fresh = withShown("https://new.example/");
    expect(commandItems(open(fresh), "linux").find((item) => item.id === "bookmarkPage")?.label).toBe("Bookmark this page");
    expect(engineCommands(fresh, { type: "bookmarkPage" })).toEqual([{ type: "bookmarkAdd", parent: "2", title: "Page", url: "https://new.example/" }]);
    // ❖D on a bookmarked page shows where it is and changes nothing; "Remove bookmark" removes it.
    const marked = withShown("https://flour.example/");
    const items = commandItems(open(marked), "linux");
    expect(items.find((item) => item.id === "bookmarkPage")?.label).toBe("Edit bookmark…");
    expect(items.find((item) => item.id === "unbookmarkPage")?.label).toBe("Remove bookmark");
    expect(engineCommands(marked, { type: "bookmarkPage" })).toEqual([]);
    expect(engineCommands(marked, { type: "bookmarkPage", remove: true })).toEqual([{ type: "bookmarkRemove", id: "5" }]);
    const shown = reduce(open(marked), { type: "bookmarkPage" });
    expect(shown.command).toBeNull();
    expect(shown.overlay).toEqual({ kind: "bookmarked", url: "https://flour.example/" });
    expect(reduce(open(marked), { type: "bookmarkPage", remove: true }).overlay).toBeNull();
    // Without Chrome's bookmarks, nothing is offered.
    expect(commandItems(open({ ...stubState(), bookmarks: undefined }), "linux").some((item) => item.id === "bookmarkPage")).toBe(false);
  });

  test("an import's bookmarks go to Chrome in a folder, and its history as Chrome's importer writes it", () => {
    const data = {
      ...emptyImport("firefox"),
      bookmarks: [
        { title: "Flour", url: "https://flour.example/", path: ["Toolbar"] },
        { title: "Rye", url: "https://rye.example/", path: ["Toolbar", "Bread"] },
        { title: "Loose", url: "https://loose.example/", path: [] },
      ],
      historyPages: [{ url: "https://flour.example/", title: "Flour", visits: 2, typed: 1, last: 1700000000000 }],
    };
    const items = bookmarkItems(data.bookmarks);
    expect(items).toEqual([
      { title: "Toolbar", children: [{ title: "Flour", url: "https://flour.example/" }, { title: "Bread", children: [{ title: "Rye", url: "https://rye.example/" }] }] },
      { title: "Loose", url: "https://loose.example/" },
    ]);
    expect(countItems(items)).toBe(3);
    const all = { spaces: true, tabs: true, favorites: true };
    expect(importLibrary(data, all)).toEqual([
      { type: "bookmarkImport", title: "Imported from Firefox", items },
      { type: "historyImport", from: "firefox", entries: data.historyPages },
    ]);
    expect(importLibrary(data, { ...all, bookmarks: false, history: false })).toEqual([]);
  });
});
