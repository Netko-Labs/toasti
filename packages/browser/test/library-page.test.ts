import { describe, expect, test } from "bun:test";
import { keyAction } from "../src/shell/Shell.tsx";
import { bookmarksOf, findBookmark, placeOf } from "../src/state/bookmarks.ts";
import { ALL_BOOKMARKS, folderList, moveTargets, shownBookmarks, totalBookmarks } from "../src/state/library-page.ts";
import { activeTab, reduce } from "../src/state/reduce.ts";
import { stubBookmarks } from "../src/state/stub-bookmarks.ts";
import { stubState } from "../src/state/stub.ts";

const NOW = 1_800_000_000_000;

describe("the Library page", () => {
  test("folders are listed with their counts, other bookmarks always and an empty bar never", () => {
    const tree = stubBookmarks(NOW);
    expect(folderList(tree).map((folder) => [folder.title, folder.depth, folder.count])).toEqual([
      ["Other bookmarks", 0, 13],
      ["Stocks and broths", 1, 4],
      ["Kettle", 1, 4],
      ["Runbooks", 2, 1],
      ["Trip to Wakayama", 1, 3],
    ]);
    expect(totalBookmarks(tree)).toBe(13);
  });

  test("a folder shows its folders, then its bookmarks; All bookmarks and a search show every one", () => {
    const tree = stubBookmarks(NOW);
    const kettle = shownBookmarks(tree, "20", "");
    expect(kettle.folders.map((folder) => folder.title)).toEqual(["Runbooks"]);
    expect(kettle.bookmarks.map((item) => item.bookmark.title)).toEqual(["Release notes draft", "Roadmap, spring", "Team directory"]);
    const all = shownBookmarks(tree, ALL_BOOKMARKS, "");
    expect(all.bookmarks).toHaveLength(13);
    expect(all.bookmarks[0]?.bookmark.title).toBe("Release notes draft");
    // A search looks everywhere, whatever folder is shown.
    expect(shownBookmarks(tree, "30", "runbook").bookmarks.map((item) => item.folders)).toEqual([["Other bookmarks", "Kettle", "Runbooks"]]);
  });

  test("a folder can't move into itself or where it already is", () => {
    const tree = stubBookmarks(NOW);
    expect(moveTargets(tree, "20").map((folder) => folder.title)).toEqual(["Stocks and broths", "Trip to Wakayama"]);
    expect(moveTargets(tree, "25").map((folder) => folder.title)).toEqual(["Other bookmarks", "Stocks and broths", "Kettle", "Trip to Wakayama"]);
  });

  test("the stub adds, moves, renames and removes as Chrome would", () => {
    let state = stubState();
    state = reduce(state, { type: "addBookmark", parent: "2", title: "Pickles" });
    const pickles = folderList(state.bookmarks!).find((folder) => folder.title === "Pickles");
    expect(pickles).toBeDefined();
    state = reduce(state, { type: "moveBookmark", id: "40", parent: pickles!.id });
    expect(placeOf(state.bookmarks!, "40")?.parent.title).toBe("Pickles");
    // Not into itself.
    expect(reduce(state, { type: "moveBookmark", id: "20", parent: "24" }).bookmarks).toBe(state.bookmarks);
    state = reduce(state, { type: "editBookmark", id: "40", title: "Sharpening" });
    expect(findBookmark(state.bookmarks!, "40")?.title).toBe("Sharpening");
    state = reduce(state, { type: "removeBookmark", id: pickles!.id });
    expect(findBookmark(state.bookmarks!, "40")).toBeNull();
    // Chrome's own folders stay.
    expect(reduce(state, { type: "removeBookmark", id: "2" }).bookmarks).toBe(state.bookmarks);
  });

  test("a bookmark's menu opens, steps to Move to, and closes once a change is asked", () => {
    let state = reduce(stubState(), { type: "openBookmarkMenu", id: "11", x: 10, y: 20 });
    expect(state.overlay).toEqual({ kind: "bookmarkMenu", id: "11", x: 10, y: 20, step: "menu" });
    state = reduce(state, { type: "bookmarkMenuStep", step: "move" });
    expect(state.overlay).toMatchObject({ step: "move" });
    state = reduce(state, { type: "moveBookmark", id: "11", parent: "30" });
    expect(state.overlay).toBeNull();
    expect(placeOf(state.bookmarks!, "11")?.parent.id).toBe("30");
  });

  test("❖D bookmarks the shown page into other bookmarks and shows the card; again, only the card", () => {
    const state = stubState();
    const tab = activeTab(state)!;
    const fresh = { ...state, bookmarks: { ...state.bookmarks!, other: { ...state.bookmarks!.other, children: [] } } };
    const press = keyAction(fresh, "linux", { key: "d", ctrl: true, alt: false, shift: false, meta: false, repeat: false });
    expect(press).toEqual({ type: "bookmarkPage" });
    const once = reduce(fresh, press!);
    expect(once.overlay).toEqual({ kind: "bookmarked", url: tab.url });
    expect(bookmarksOf(once.bookmarks, tab.url).map((mark) => placeOf(once.bookmarks!, mark.id)?.parent.id)).toEqual(["2"]);
    const twice = reduce(once, { type: "bookmarkPage" });
    expect(bookmarksOf(twice.bookmarks, tab.url)).toHaveLength(1);
    expect(bookmarksOf(reduce(once, { type: "bookmarkPage", remove: true }).bookmarks, tab.url)).toHaveLength(0);
  });
});
