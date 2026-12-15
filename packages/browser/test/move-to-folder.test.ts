import { describe, expect, test } from "bun:test";
import { reduce } from "../src/state/reduce.ts";
import { folderTargets } from "../src/state/spaces.ts";
import { stubState } from "../src/state/stub.ts";
import type { Action, BrowserState, Space } from "../src/state/types.ts";

const run = (state: BrowserState, ...actions: Action[]): BrowserState => actions.reduce(reduce, state);
const work = (state: BrowserState): Space => state.spaces.find((space) => space.id === "work") as Space;

describe("the tab menu's Move to folder", () => {
  test("a Today tab goes into an existing folder, last in it, and the folder opens", () => {
    let state = run(stubState(), { type: "switchSpace", space: "work" }, { type: "toggleFolder", folder: "f-reading" });
    expect(work(state).folders[0]?.open).toBe(false);
    state = run(state, { type: "moveToFolder", tabs: ["prices"], folder: "f-reading" });
    expect(work(state).tabs.map((t) => [t.id, t.folder ?? null])).toEqual([
      ["intranet", null],
      ["wiki", "f-reading"],
      ["prices", "f-reading"],
      ["release", null],
      ["blank", null],
    ]);
    expect(work(state).folders[0]?.open).toBe(true);
  });

  test("a pinned tab is unpinned into it; a tab of another Space, or one already there, stays", () => {
    const state = run(stubState(), { type: "moveToFolder", tabs: ["intranet", "ume", "wiki"], folder: "f-reading" });
    const tabs = work(state).tabs;
    expect(tabs.find((t) => t.id === "intranet")).toMatchObject({ folder: "f-reading" });
    expect(tabs.find((t) => t.id === "intranet")?.pinned).toBeUndefined();
    expect(state.spaces.find((s) => s.id === "home")?.tabs.find((t) => t.id === "ume")?.folder).toBeUndefined();
    // Nothing to move: the Spaces as they were.
    const same = stubState();
    expect(reduce(same, { type: "moveToFolder", tabs: ["wiki"], folder: "f-reading" }).spaces).toBe(same.spaces);
    expect(reduce(same, { type: "moveToFolder", tabs: ["prices"], folder: "gone" }).spaces).toBe(same.spaces);
  });

  test("the menu lists the Space's folders but the one the tabs are in, and closes after the move", () => {
    const base = stubState();
    expect(folderTargets(work(base), ["prices"]).map((f) => f.id)).toEqual(["f-reading"]);
    expect(folderTargets(work(base), ["wiki"])).toEqual([]);
    // Two folders: from one, the other.
    const two = run(base, { type: "newFolder", tabs: ["prices"] });
    const made = work(two).folders.at(-1)?.id as string;
    expect(folderTargets(work(two), ["prices"]).map((f) => f.id)).toEqual(["f-reading"]);
    expect(folderTargets(work(two), ["release"]).map((f) => f.id)).toEqual(["f-reading", made]);
    // The menu's steps.
    let state = run(base, { type: "openTabMenu", tab: "prices", x: 10, y: 10 } as Action, { type: "tabMenuFolder" });
    expect(state.overlay).toMatchObject({ kind: "tabMenu", folders: true });
    state = run(state, { type: "moveToFolder", tabs: ["prices"], folder: "f-reading" });
    expect(state.overlay).toBeNull();
  });
});
