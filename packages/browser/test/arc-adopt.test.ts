import { describe, expect, test } from "bun:test";
import { engineCommands } from "../src/bridge/commands.ts";
import type { EngineTab } from "../src/bridge/protocol.ts";
import { commandItems } from "../src/state/commands.ts";
import { reduce } from "../src/state/reduce.ts";
import { parseSession, snapshotSession } from "../src/state/session.ts";
import { awayFromHome, favoritePlaying } from "../src/state/favorites.ts";
import { CLEANUP_MS, idleTabs, tabLabel } from "../src/state/spaces.ts";
import { stubState } from "../src/state/stub.ts";
import type { Action, BrowserState, Tab } from "../src/state/types.ts";

const run = (state: BrowserState, ...actions: Action[]): BrowserState => actions.reduce(reduce, state);
const find = (state: BrowserState, id: string): Tab | undefined => state.spaces.flatMap((s) => s.tabs).find((t) => t.id === id);

const engineTab = (id: number, url: string, extra: Partial<EngineTab> = {}): EngineTab => ({
  id,
  window: 1,
  title: `Tab ${id}`,
  url,
  loading: false,
  back: false,
  forward: false,
  active: id === 1,
  favicon: "",
  progress: 1,
  crashed: "",
  target: "",
  audible: false,
  muted: false,
  ...extra,
});

describe("renaming", () => {
  test("a pinned tab takes a name of its own, and an empty one gives the title back", () => {
    let state = run(stubState(), { type: "switchSpace", space: "work" }, { type: "startRename", what: "tab", id: "intranet", x: 10, y: 10 });
    expect(state.overlay).toMatchObject({ kind: "rename", what: "tab", id: "intranet", text: "Team directory" });
    state = run(state, { type: "renameText", text: "  People  " }, { type: "saveRename" });
    expect(state.overlay).toBeNull();
    expect(tabLabel(find(state, "intranet") as Tab)).toBe("People");
    // The command bar finds it by its name too.
    const typed = run(state, { type: "openCommand", newTab: false }, { type: "query", text: "people" });
    expect(commandItems(typed, "linux").map((item) => item.label)).toContain("People");
    state = run(state, { type: "startRename", what: "tab", id: "intranet", x: 0, y: 0 }, { type: "renameText", text: " " }, { type: "saveRename" });
    expect(tabLabel(find(state, "intranet") as Tab)).toBe("Team directory");
  });

  test("a tab that isn't pinned isn't named, and unpinning forgets the name", () => {
    const state = stubState();
    expect(run(state, { type: "startRename", what: "tab", id: "ume", x: 0, y: 0 }).overlay).toBeNull();
    let named = run(state, { type: "startRename", what: "tab", id: "intranet", x: 0, y: 0 }, { type: "renameText", text: "People" }, { type: "saveRename" });
    named = run(named, { type: "pinTab", tab: "intranet", pinned: false });
    expect(find(named, "intranet")).not.toHaveProperty("name");
    expect(find(named, "intranet")).not.toHaveProperty("home");
  });

  test("a folder is renamed from its menu; an empty name keeps the old", () => {
    let state = run(stubState(), { type: "newFolder", tabs: ["ume", "knife"] });
    const folder = state.spaces.find((s) => s.id === "home")?.folders[0];
    expect(folder).toBeDefined();
    const id = folder?.id as string;
    state = run(state, { type: "openFolderMenu", folder: id, x: 5, y: 5 });
    expect(state.overlay).toMatchObject({ kind: "folderMenu", folder: id });
    state = run(state, { type: "startRename", what: "folder", id, x: 5, y: 5 }, { type: "renameText", text: "Kitchen" }, { type: "saveRename" });
    expect(state.spaces.find((s) => s.id === "home")?.folders[0]?.name).toBe("Kitchen");
    state = run(state, { type: "startRename", what: "folder", id, x: 5, y: 5 }, { type: "renameText", text: "" }, { type: "saveRename" });
    expect(state.spaces.find((s) => s.id === "home")?.folders[0]?.name).toBe("Kitchen");
  });

  test("names and pinned pages are kept between runs", () => {
    const state = run(stubState(), { type: "startRename", what: "tab", id: "intranet", x: 0, y: 0 }, { type: "renameText", text: "People" }, { type: "saveRename" });
    const saved = snapshotSession(state).tabs.find((t) => t.url === "https://intranet.example/people");
    expect(saved).toMatchObject({ pinned: true, name: "People", home: "https://intranet.example/people" });
    const parsed = parseSession(JSON.stringify({ space: "work", tabs: [saved, { url: "https://x.example/", space: "work", name: "Not pinned" }] }));
    expect(parsed.tabs[0]).toMatchObject({ name: "People", home: "https://intranet.example/people" });
    expect(parsed.tabs[1]).not.toHaveProperty("name");
  });
});

describe("the pinned page", () => {
  test("a pinned tab that went elsewhere goes back, or keeps the new page", () => {
    let state = run(stubState(), { type: "switchSpace", space: "work" }, { type: "activate", tab: "intranet" });
    state = run(state, { type: "go", text: "https://intranet.example/teams", newTab: false });
    const away = find(state, "intranet") as Tab;
    expect(away.url).toBe("https://intranet.example/teams");
    expect(awayFromHome(away, [])).toBe(true);
    const back = run(state, { type: "backToPinned", tab: "intranet" });
    expect(find(back, "intranet")?.url).toBe("https://intranet.example/people");
    expect(awayFromHome(find(back, "intranet") as Tab, [])).toBe(false);
    const here = run(state, { type: "pinHere", tab: "intranet" });
    expect(find(here, "intranet")?.home).toBe("https://intranet.example/teams");
    expect(awayFromHome(find(here, "intranet") as Tab, [])).toBe(false);
  });

  test("with Chrome, going back loads the pinned page in that tab", () => {
    let state = reduce(stubState(true), { type: "engineTabs", tabs: [engineTab(1, "https://a.example/"), engineTab(2, "https://b.example/", { active: false })] });
    state = run(state, { type: "pinTab", tab: "e2", pinned: true });
    state = reduce(state, { type: "engineTabs", tabs: [engineTab(1, "https://a.example/"), engineTab(2, "https://b.example/next", { active: false })] });
    expect(find(state, "e2")).toMatchObject({ pinned: true, home: "https://b.example/", url: "https://b.example/next" });
    expect(engineCommands(state, { type: "backToPinned", tab: "e2" })).toEqual([
      { type: "activate", tab: 2 },
      { type: "go", url: "https://b.example/", tab: 2 },
    ]);
    // Chrome reports it; the shell doesn't change the address itself.
    expect(find(run(state, { type: "backToPinned", tab: "e2" }), "e2")?.url).toBe("https://b.example/next");
    expect(engineCommands(state, { type: "backToPinned", tab: "e1" })).toEqual([]);
  });
});

describe("sound", () => {
  test("a playing tab is never cleaned up, and waits from when it stops", () => {
    const at = 1_000_000_000;
    const later = at + CLEANUP_MS["1d"] + 1;
    const spaced = (state: BrowserState): BrowserState => ({
      ...state,
      spaces: state.spaces.map((s) => ({ ...s, cleanup: "1d" as const, tabs: s.tabs.map((t) => ({ ...t, lastActive: at })) })),
    });
    const tabs = (audible: boolean): EngineTab[] => [engineTab(1, "https://a.example/"), engineTab(2, "https://radio.example/", { active: false, audible })];
    let state = spaced(reduce(stubState(true), { type: "engineTabs", tabs: tabs(true) }));
    expect(idleTabs(state, later).map(({ tab }) => tab.id)).not.toContain("e2");
    state = reduce(state, { type: "engineTabs", tabs: tabs(false), at: later });
    expect(find(state, "e2")?.lastActive).toBe(later);
    expect(idleTabs(state, later + 1).map(({ tab }) => tab.id)).not.toContain("e2");
  });

  test("a Favorite shows a speaker while its own tab plays, in any Space", () => {
    const stub = stubState();
    const bound = stub.spaces.map((s) => ({ ...s, tabs: s.tabs.map((t) => (t.id === "ume" ? { ...t, favorite: "ume" } : t)) }));
    const state = { ...stub, spaces: bound, space: "work" };
    const pin = state.pins.find((p) => p.id === "ume");
    expect(pin).toBeDefined();
    expect(favoritePlaying(state, pin!)?.id).toBe("ume");
    const quiet = { ...state, spaces: state.spaces.map((s) => ({ ...s, tabs: s.tabs.map((t) => ({ ...t, audible: false })) })) };
    expect(favoritePlaying(quiet, pin!)).toBeUndefined();
  });
});
