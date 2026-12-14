import { describe, expect, test } from "bun:test";
import type { WindowKeyInfo } from "@mirinjs/metal";
import { shiftShortcutLabel } from "../src/platform.ts";
import { keyAction } from "../src/shell/Shell.tsx";
import { findBookmark } from "../src/state/bookmarks.ts";
import { reorderIndex } from "../src/state/library-page.ts";
import { shortcutRows } from "../src/state/settings-page.ts";
import { stubBookmarkChange, stubBookmarks } from "../src/state/stub-bookmarks.ts";
import { stubState } from "../src/state/stub.ts";
import { reduce } from "../src/state/reduce.ts";

const key = (k: string, mods: Partial<WindowKeyInfo>): WindowKeyInfo => ({ key: k, ctrl: false, alt: false, shift: false, meta: false, repeat: false, ...mods });
const kids = (tree: ReturnType<typeof stubBookmarks>, id: string) => findBookmark(tree, id)?.children?.map((c) => c.id) ?? [];

describe("the Library's loose ends", () => {
  test("a drop between two in a folder gives Chrome's index (counted before the move), none where it is", () => {
    const tree = stubBookmarks(0);
    expect(kids(tree, "10")).toEqual(["11", "12", "13", "14"]);
    // 11 dropped after 13: Chrome's index 3 (before the move).
    expect(reorderIndex(tree, "10", "11", "13", true)).toBe(3);
    expect(reorderIndex(tree, "10", "14", "11", false)).toBe(0);
    // Before its next, or after its last: it stays.
    expect(reorderIndex(tree, "10", "11", "12", false)).toBeNull();
    expect(reorderIndex(tree, "10", "12", "11", true)).toBeNull();
    expect(reorderIndex(tree, "10", "11", "11", true)).toBeNull();
    // Not in the folder.
    expect(reorderIndex(tree, "10", "21", "11", true)).toBeNull();
  });

  test("the stub moves as Chrome's BookmarkModel::Move does", () => {
    const tree = stubBookmarks(0);
    const later = stubBookmarkChange(tree, { type: "moveBookmark", id: "11", parent: "10", index: 3 }, 0);
    expect(kids(later, "10")).toEqual(["12", "13", "11", "14"]);
    const earlier = stubBookmarkChange(tree, { type: "moveBookmark", id: "14", parent: "10", index: 0 }, 0);
    expect(kids(earlier, "10")).toEqual(["14", "11", "12", "13"]);
    const end = stubBookmarkChange(tree, { type: "moveBookmark", id: "11", parent: "10", index: 4 }, 0);
    expect(kids(end, "10")).toEqual(["12", "13", "14", "11"]);
  });

  test("❖⇧O opens the Library (Ctrl+Shift+O off Dashi), and Shortcuts lists it", () => {
    const state = stubState();
    expect(keyAction(state, "dashi", key("o", { meta: true, shift: true }))).toEqual({ type: "openPage", page: "library" });
    expect(keyAction(state, "linux", key("o", { ctrl: true, shift: true }))).toEqual({ type: "openPage", page: "library" });
    expect(keyAction(state, "linux", key("o", { ctrl: true }))).toBeNull();
    expect(shiftShortcutLabel("dashi", "O")).toBe("❖⇧O");
    expect(shiftShortcutLabel("linux", "o")).toBe("Ctrl+Shift+O");
    expect(shortcutRows("mac").flatMap((g) => g.keys).find((k) => k.name.startsWith("Library"))?.keys).toBe("⌘⇧O");
  });

  test("grid or list is a pref the settings file keeps", () => {
    const state = stubState();
    expect(state.prefs.libraryView).toBe("grid");
    expect(reduce(state, { type: "setPrefs", prefs: { libraryView: "list" } }).prefs.libraryView).toBe("list");
  });
});
