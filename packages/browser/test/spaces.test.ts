import { describe, expect, test } from "bun:test";
import { commandItems } from "../src/state/commands.ts";
import { activeTab, currentSpace, reduce } from "../src/state/reduce.ts";
import { parseSavedSpaces, snapshot, withSaved } from "../src/state/saved.ts";
import { parseSession, restoredPlaces, snapshotSession } from "../src/state/session.ts";
import { CLEANUP_MS, idleTabs } from "../src/state/spaces.ts";
import { stubState } from "../src/state/stub.ts";
import type { Action, BrowserState } from "../src/state/types.ts";
import { dropTarget, newGeometry, NO_SWIPE, swiped } from "../src/shell/drag.ts";
import { keyAction } from "../src/shell/Shell.tsx";
import type { EngineTab } from "../src/bridge/protocol.ts";

const run = (state: BrowserState, ...actions: Action[]): BrowserState => actions.reduce(reduce, state);
const ids = (state: BrowserState, space: string): string[] =>
  (state.spaces.find((s) => s.id === space)?.tabs ?? []).map((tab) => tab.id);
const key = (k: string, mods: Partial<{ ctrl: boolean; meta: boolean; alt: boolean; shift: boolean }> = {}) => ({
  key: k,
  ctrl: false,
  meta: false,
  alt: false,
  shift: false,
  repeat: false,
  ...mods,
});

describe("the stub's Spaces", () => {
  test("keep pinned tabs first, then folders, then Today", () => {
    const state = stubState();
    expect(ids(state, "work")).toEqual(["intranet", "wiki", "release", "prices", "blank"]);
    expect(state.spaces.at(-1)?.agent).toBe(true);
  });
});

describe("switching", () => {
  test("⌃digits count your Spaces, not the agents'", () => {
    const state = stubState();
    expect(run(state, { type: "switchSpaceAt", index: 1 }).space).toBe("work");
    expect(run(state, { type: "switchSpaceAt", index: 3 }).space).toBe("home");
    expect(keyAction(state, "mac", key("2", { ctrl: true }))).toEqual({ type: "switchSpaceAt", index: 1 });
    expect(keyAction(state, "linux", key("2", { alt: true }))).toEqual({ type: "switchSpaceAt", index: 1 });
    // On Dashi ⌃1–⌃9 are Dashi's desktops and never arrive; a Ctrl+digit that does is ❖ and the digit.
    expect(keyAction(state, "dashi", key("2", { ctrl: true }))).toEqual({ type: "activateAt", index: 1 });
    // Off Dashi, Ctrl+digits stay the tabs'.
    expect(keyAction(state, "linux", key("2", { ctrl: true }))).toEqual({ type: "activateAt", index: 1 });
    expect(keyAction(state, "dashi", key("2", { meta: true }))).toEqual({ type: "activateAt", index: 1 });
  });

  test("a swipe cycles through yours, then the agents', round", () => {
    let state = stubState();
    state = run(state, { type: "cycleSpace", by: -1 });
    expect(state.space).toBe("agent-claude");
    state = run(state, { type: "cycleSpace", by: 1 });
    expect(state.space).toBe("home");
  });

  test("❖9 shows the Space's last tab", () => {
    const state = run(stubState(), { type: "activateAt", index: 8 });
    expect(activeTab(state)?.id).toBe("knife");
  });

  test("a two-finger swipe switches once per swipe", () => {
    let swipe = NO_SWIPE;
    let fired: (1 | -1)[] = [];
    for (let at = 1000; at < 1200; at += 16) {
      const step = swiped(swipe, -1, 0.1, at);
      swipe = step.swipe;
      if (step.by !== null) fired = [...fired, step.by];
    }
    expect(fired).toEqual([1]);
    // Scrolling the list (mostly vertical) never switches.
    expect(swiped(NO_SWIPE, 3, 10, 5000).by).toBeNull();
    expect(swiped({ dx: 3, at: 5000, fired: 0 }, 2, 0, 5010).by).toBe(-1);
  });
});

describe("moving tabs", () => {
  test("to another Space: on top of its Today, unpinned, out of folders", () => {
    const state = run(stubState(), { type: "switchSpace", space: "work" }, { type: "moveTabs", tabs: ["intranet", "wiki"], space: "home" });
    expect(ids(state, "home").slice(0, 2)).toEqual(["intranet", "wiki"]);
    const moved = state.spaces.find((s) => s.id === "home")?.tabs[0];
    expect(moved?.pinned).toBeUndefined();
    expect(ids(state, "work")).toEqual(["release", "prices", "blank"]);
  });

  test("the selection goes with a dragged tab dropped on a Space", () => {
    let state = run(
      stubState(),
      { type: "selectTab", tab: "kombu", how: "toggle" },
      { type: "selectTab", tab: "miso", how: "toggle" },
      { type: "dragTab", drag: { tab: "kombu", over: { space: "weekend" } } },
      { type: "dropTab" },
    );
    expect(ids(state, "weekend")).toEqual(["kombu", "miso", "ramen"]);
    expect(state.drag).toBeNull();
    // Reordering within the Space.
    state = run(state, { type: "dragTab", drag: { tab: "knife", over: { index: 0 } } }, { type: "dropTab" });
    expect(ids(state, "home")).toEqual(["knife", "stock", "ume"]);
  });

  test("⇧ click takes the range from the shown tab", () => {
    const state = run(stubState(), { type: "selectTab", tab: "miso", how: "range" });
    expect(state.selected).toEqual(["stock", "kombu", "ume", "miso"]);
    expect(run(state, { type: "activate", tab: "ume" }).selected).toEqual([]);
  });

  test("a tab dropped among pinned ones is pinned; dropped in a folder joins it", () => {
    let state = run(stubState(), { type: "switchSpace", space: "work" }, { type: "reorderTab", tab: "blank", index: 0 });
    expect(state.spaces.find((s) => s.id === "work")?.tabs[0]).toMatchObject({ id: "blank", pinned: true });
    state = run(state, { type: "reorderTab", tab: "prices", index: 2 });
    expect(state.spaces.find((s) => s.id === "work")?.tabs.find((t) => t.id === "prices")?.folder).toBe("f-reading");
  });

  test("⌃⇧M opens the command bar on the Spaces to move to", () => {
    const state = stubState();
    const action = keyAction(state, "dashi", key("m", { ctrl: true, shift: true }));
    expect(action).toEqual({ type: "openCommand", newTab: false, mode: "move" });
    const open = run(state, action as Action);
    const items = commandItems(open, "dashi");
    expect(items.map((item) => item.label)).toEqual(["Work", "Weekend", "New Space with this tab…"]);
    const moved = run(open, (items[0] as { action: Action }).action);
    expect(ids(moved, "work")).toContain("stock");
    // The Space shown keeps a tab to show.
    expect(activeTab(moved)?.id).toBe("kombu");
  });
});

describe("folders and pins", () => {
  test("a new folder takes the tabs; deleting it gives them back to Today", () => {
    let state = run(stubState(), { type: "newFolder", tabs: ["ume", "knife"] });
    const home = currentSpace(state);
    expect(home.folders.map((f) => f.name)).toEqual(["Folder 1"]);
    expect(home.tabs.map((t) => t.id)).toEqual(["ume", "knife", "stock", "kombu", "miso"]);
    state = run(state, { type: "deleteFolder", folder: home.folders[0]?.id as string });
    expect(currentSpace(state).tabs.every((t) => t.folder === undefined)).toBe(true);
  });

  test("Favorites are shared and kept once per address", () => {
    let state = run(stubState(), { type: "favorite", tab: "kombu" }, { type: "favorite", tab: "kombu" });
    expect(state.pins.filter((pin) => pin.url === "https://kombu.shop/guide")).toHaveLength(1);
    const added = state.pins.at(-1)?.id as string;
    state = run(state, { type: "unfavorite", pin: added });
    expect(state.pins.some((pin) => pin.id === added)).toBe(false);
  });
});

describe("the sheet", () => {
  test("a new Space with these tabs goes before the agents' and is shown", () => {
    let state = run(stubState(), { type: "newSpace", tabs: ["kombu"] });
    expect(state.overlay).toMatchObject({ kind: "sheet", draft: { space: null, color: "avocado" } });
    state = run(state, { type: "draft", change: { name: "Shopping", icon: "shopping-cart" } }, { type: "saveSpace" });
    const made = state.spaces.find((s) => s.name === "Shopping");
    expect(made).toMatchObject({ icon: "shopping-cart", color: "avocado", tabs: [{ id: "kombu" }] });
    expect(state.space).toBe(made?.id as string);
    expect(state.spaces.at(-1)?.agent).toBe(true);
    expect(state.overlay).toBeNull();
  });

  test("editing keeps the tabs; deleting sends them to Cleaned up", () => {
    let state = run(stubState(), { type: "editSpace", space: "work" }, { type: "draft", change: { name: "Office", color: "#123456" } }, { type: "saveSpace" });
    expect(state.spaces.find((s) => s.id === "work")).toMatchObject({ name: "Office", color: "#123456" });
    state = run(state, { type: "switchSpace", space: "work" }, { type: "deleteSpace", space: "work", at: 5 } as Action);
    expect(state.spaces.some((s) => s.id === "work")).toBe(false);
    expect(state.space).toBe("home");
    expect(state.cleaned.map((c) => c.title)).toContain("Release notes draft");
    // The command bar opens them again, in the current Space.
    state = run(state, { type: "openCommand", newTab: false, mode: "cleaned" });
    const items = commandItems(state, "dashi", 10);
    expect(items[0]?.group).toBe("Cleaned up");
    state = run(state, (items[0] as { action: Action }).action);
    expect(currentSpace(state).id).toBe("home");
    expect(state.cleaned).toHaveLength(4);
  });

  test("the last of your Spaces stays", () => {
    let state = stubState();
    state = run(state, { type: "deleteSpace", space: "work" }, { type: "deleteSpace", space: "weekend" }, { type: "deleteSpace", space: "home" });
    expect(state.spaces.filter((s) => !s.agent).map((s) => s.id)).toEqual(["home"]);
  });
});

describe("cleaning up", () => {
  test("idle tabs go after the Space's time, never pinned or shown ones", () => {
    const at = 1_000_000_000;
    let state = run(stubState(), { type: "switchSpace", space: "work" });
    state = { ...state, spaces: state.spaces.map((s) => ({ ...s, tabs: s.tabs.map((t) => ({ ...t, lastActive: at })) })) };
    const later = at + CLEANUP_MS["1w"] + 1;
    expect(idleTabs(state, later).map(({ tab }) => tab.id)).toEqual(["wiki", "prices", "blank"]);
    state = run(state, { type: "sweep", now: later });
    expect(ids(state, "work")).toEqual(["intranet", "release"]);
    // Home doesn't clean up (off by default).
    expect(ids(state, "home")).toHaveLength(5);
    expect(state.cleaned.map((c) => c.space)).toEqual(["work", "work", "work"]);
  });

  test("seeing a tab stamps it", () => {
    const state = reduce(stubState(), { type: "activate", tab: "kombu", at: 42 });
    expect(activeTab(state)?.lastActive).toBe(42);
  });
});

describe("drag geometry", () => {
  const geometry = newGeometry();
  geometry.spaces.set("work", { x: 40, y: 700, width: 20, height: 28 });
  geometry.spaces.set("home", { x: 10, y: 700, width: 60, height: 28 });
  ["stock", "kombu", "ume"].forEach((id, i) => {
    geometry.rows.set(id, { x: 10, y: 100 + 40 * i, width: 230, height: 36 });
  });
  const order = ["stock", "kombu", "ume"];

  test("onto another Space's pill, or a place among the rows", () => {
    expect(dropTarget(geometry, 50, 710, "stock", order, "home")).toEqual({ space: "work" });
    expect(dropTarget(geometry, 20, 710, "stock", order, "home")).toBeNull();
    expect(dropTarget(geometry, 100, 105, "ume", order, "home")).toEqual({ index: 0 });
    expect(dropTarget(geometry, 100, 165, "stock", order, "home")).toEqual({ index: 1 });
    expect(dropTarget(geometry, 100, 220, "stock", order, "home")).toEqual({ index: 2 });
    expect(dropTarget(geometry, 600, 150, "stock", order, "home")).toBeNull();
  });

  test("a visible folder header takes drops even without any visible tab rows", () => {
    const list = newGeometry();
    list.viewport = { x: 1040, y: 96, width: 230, height: 510 };
    list.folders.set("reading", { x: 1040, y: 80, width: 230, height: 34 });
    expect(dropTarget(list, 1100, 105, "only", ["only"], "work")).toEqual({ folder: "reading" });
    expect(dropTarget(list, 1100, 89, "only", ["only"], "work")).toBeNull();
    list.rows.set("next", { x: 1040, y: 118, width: 230, height: 34 });
    expect(dropTarget(list, 1100, 110, "only", ["only", "next"], "work")).toEqual({ folder: "reading" });
    expect(dropTarget(list, 1100, 124, "only", ["only", "next"], "work")).toEqual({ index: 0 });
  });

  test("the lower half of the last child stays in its folder before Today", () => {
    const list = newGeometry();
    list.rows.set("stock", { x: 28, y: 100, width: 212, height: 28, folder: "recipes" });
    list.rows.set("kombu", { x: 28, y: 132, width: 212, height: 28, folder: "recipes" });
    list.rows.set("ume", { x: 10, y: 200, width: 230, height: 28 });
    const target = (y: number) => dropTarget(list, 100, y, "knife", [...order, "knife"], "home");
    expect(target(123)).toEqual({ index: 1 });
    expect(target(155)).toEqual({ folder: "recipes" });
    expect(target(202)).toEqual({ index: 2 });
  });

  test("onto the page, a tab opens in split view where it can", () => {
    const withPage = { ...geometry, page: { x: 258, y: 8, width: 1000, height: 780 } };
    expect(dropTarget(withPage, 600, 150, "stock", order, "home", true)).toEqual({ split: true });
    expect(dropTarget(withPage, 600, 150, "stock", order, "home", false)).toBeNull();
    // The rows still win where they reach.
    expect(dropTarget(withPage, 250, 105, "ume", order, "home", true)).toEqual({ index: 0 });
    // Dropped there, the list stays as it was: the row sends `splitWith` itself.
    const state = reduce(stubState(), { type: "dragTab", drag: { tab: "kombu", over: { split: true } } });
    const dropped = reduce(state, { type: "dropTab" });
    expect(dropped.drag).toBeNull();
    expect(currentSpace(dropped).tabs.map((t) => t.id)).toEqual(currentSpace(state).tabs.map((t) => t.id));
  });
});

describe("the settings file", () => {
  test("keeps your Spaces, not the agents', and reads back", () => {
    const state = run(stubState(), { type: "newFolder", tabs: ["ume"] }, { type: "switchSpace", space: "work" });
    const saved = parseSavedSpaces(JSON.parse(JSON.stringify(snapshot(state))));
    expect(saved?.spaces.map((s) => s.id)).toEqual(["home", "work", "weekend"]);
    expect(saved?.current).toBe("work");
    const back = withSaved(stubState(), saved);
    expect(back.space).toBe("work");
    expect(back.spaces.find((s) => s.id === "home")?.folders).toHaveLength(1);
    expect(back.spaces.at(-1)?.agent).toBe(true);
  });

  test("with Chrome, restored tabs go back with their pin, folder and when they were seen", () => {
    const tab = (id: number, url: string, active = false): EngineTab => ({
      id,
      window: 1,
      title: "",
      url,
      loading: false,
      back: false,
      forward: false,
      active,
      favicon: "",
      progress: 1,
      crashed: "",
      target: "",
      audible: false,
      muted: false,
    });
    const session = parseSession(
      JSON.stringify({
        version: 1,
        space: "home",
        tabs: [
          { url: "https://a.example/", space: "home" },
          { url: "https://b.example/", space: "work", pinned: true, seen: 7 },
          { url: "https://c.example/", space: "work", folder: 9 },
        ],
      }),
    );
    expect(session.tabs[2]).toEqual({ url: "https://c.example/", space: "work" });
    const engine = stubState(true);
    const tabs = [tab(1, "https://a.example/", true), tab(2, "https://b.example/"), tab(3, "https://new.example/")];
    const homes = restoredPlaces(session, tabs, engine.spaces.map((s) => s.id));
    const placed = reduce(engine, { type: "engineTabs", tabs, homes, at: 100 });
    expect(placed.spaces.find((s) => s.id === "work")?.tabs[0]).toMatchObject({ url: "https://b.example/", pinned: true, lastActive: 7 });
    // A tab Chrome opens that wasn't kept lands in the Space shown, seen now.
    expect(placed.spaces.find((s) => s.id === "home")?.tabs.map((t) => [t.url, t.lastActive])).toEqual([
      ["https://a.example/", 100],
      ["https://new.example/", 100],
    ]);
    // And the next save keeps them so; a pinned tab saved before it had a page of its own takes the one it shows.
    expect(snapshotSession(placed).tabs.find((t) => t.url === "https://b.example/")).toEqual({
      url: "https://b.example/",
      space: "work",
      pinned: true,
      home: "https://b.example/",
      seen: 7,
    });
  });

  test("a broken file keeps what is valid", () => {
    expect(parseSavedSpaces({ spaces: [{ id: "x", name: "X", color: "not a colour" }, { id: "y", name: "Y", color: "ume" }] })?.spaces.map((s) => s.id)).toEqual(["y"]);
    expect(parseSavedSpaces("nonsense")).toBeUndefined();
  });
});
