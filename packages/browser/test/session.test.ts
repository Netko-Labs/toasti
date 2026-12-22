import { describe, expect, test } from "bun:test";
import type { EngineTab } from "../src/bridge/protocol.ts";
import { START_NEW_TAB } from "../src/state/engine-tabs.ts";
import { ENGINE_NEW_TAB } from "../src/state/internal.ts";
import { currentSpace, reduce } from "../src/state/reduce.ts";
import {
  parseSession,
  reopenedTabs,
  restoredHomes,
  restoredPlaces,
  type SavedSession,
  sessionPath,
  sessionSaver,
  snapshotSession,
} from "../src/state/session.ts";
import { stubState } from "../src/state/stub.ts";
import type { BrowserState } from "../src/state/types.ts";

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

describe("the session", () => {
  test("lives beside the settings, unless TOASTI_SESSION names another file", () => {
    expect(sessionPath("/c/toasti/settings.json", {})).toBe("/c/toasti/session.json");
    expect(sessionPath("/c/toasti/settings.json", { TOASTI_SESSION: "/t/s.json" })).toBe("/t/s.json");
  });

  test("a broken file gives an empty session, and bad tabs are dropped", () => {
    expect(parseSession("nope").tabs).toEqual([]);
    const parsed = parseSession(JSON.stringify({ space: "home", tabs: [{ url: "https://a/", space: "work" }, { url: 3 }] }));
    expect(parsed).toEqual({ version: 1, space: "home", tabs: [{ url: "https://a/", space: "work" }] });
  });

  test("restored tabs go back to their Spaces, by address, in order", () => {
    // A run: three tabs, one opened in a second Space.
    let state = stubState(true);
    const first = state.space;
    const second = state.spaces.find((space) => space.id !== first)?.id as string;
    state = reduce(state, { type: "engineTabs", tabs: [tab(1, "https://a.test/", true), tab(2, "https://b.test/")] });
    state = reduce(state, { type: "switchSpace", space: second });
    state = reduce(state, {
      type: "engineTabs",
      tabs: [tab(1, "https://a.test/"), tab(2, "https://b.test/"), tab(3, "https://a.test/", true)],
    });
    const saved = snapshotSession(state);
    expect(saved.tabs).toEqual([
      { url: "https://a.test/", space: first },
      { url: "https://b.test/", space: first },
      { url: "https://a.test/", space: second },
    ]);

    // The next Chrome restores them with new ids, and a new tab of its own.
    const restored = [
      tab(41, "https://a.test/"),
      tab(42, "https://b.test/"),
      tab(43, "https://a.test/", true),
      tab(44, "https://new.test/"),
    ];
    const spaces = state.spaces.map((space) => space.id);
    const homes = restoredHomes(saved, restored, spaces);
    expect(homes).toEqual({ e41: first, e42: first, e43: second });
    const next = reduce(stubState(true), { type: "engineTabs", tabs: restored, homes });
    expect(next.space).toBe(second);
    expect(next.spaces.find((s) => s.id === first)?.tabs.map((t) => t.id)).toEqual(["e41", "e42"]);
    expect(next.spaces.find((s) => s.id === second)?.tabs.map((t) => t.id)).toEqual(["e43", "e44"]);
  });

  test("a Space that's gone gives its tabs none", () => {
    const homes = restoredHomes({ version: 1, space: "", tabs: [{ url: "https://a/", space: "gone" }] }, [tab(1, "https://a/")], [
      "work",
    ]);
    expect(homes).toEqual({});
  });
});

describe("starting in the saved Space", () => {
  const yt = "https://www.youtube.com/watch?v=x&list=RDx&start_radio=1";
  const begin = (space: string): BrowserState => ({ ...stubState(true), space });
  const start = (state: BrowserState, saved: SavedSession, tabs: EngineTab[]): BrowserState =>
    reduce(state, {
      type: "engineTabs",
      tabs,
      homes: restoredPlaces(saved, tabs, state.spaces.map((space) => space.id)),
      start: true,
    });

  test("an empty saved Space opens on a new tab, not on the tab Chrome restored in another Space", () => {
    const saved = { version: 1 as const, space: "weekend", tabs: [{ url: yt, space: "home", seen: 5 }] };
    let state = start(begin("weekend"), saved, [tab(7, yt, true)]);
    expect(state.space).toBe("weekend");
    expect(state.engineStart).toBe(START_NEW_TAB);
    expect(state.spaces.find((s) => s.id === "home")?.tabs.map((t) => t.id)).toEqual(["e7"]);
    // Chrome still shows the restored tab a moment longer (it loads, its title comes): the shell stays.
    state = reduce(state, { type: "engineTabs", tabs: [{ ...tab(7, yt, true), title: "Radio" }] });
    expect(state.space).toBe("weekend");
    expect(state.engineStart).toBe(START_NEW_TAB);
    // Chrome's new tab arrives in front: it is the Space's, shown as Toasti's new tab page.
    state = reduce(state, { type: "engineTabs", tabs: [tab(7, yt), tab(8, ENGINE_NEW_TAB, true)] });
    expect(state.space).toBe("weekend");
    expect(currentSpace(state).tabs.map((t) => t.id)).toEqual(["e8"]);
    expect(state.engineStart).toBeNull();
  });

  test("a saved Space with tabs shows its last seen one, and Chrome is asked to show it", () => {
    const saved = {
      version: 1 as const,
      space: "work",
      tabs: [
        { url: "https://a.test/", space: "home", seen: 9 },
        { url: "https://b.test/", space: "work", seen: 3 },
        { url: "https://c.test/", space: "work", seen: 8 },
      ],
    };
    const restored = [tab(1, "https://a.test/", true), tab(2, "https://b.test/"), tab(3, "https://c.test/")];
    let state = start(begin("work"), saved, restored);
    expect(state.space).toBe("work");
    expect(currentSpace(state).active).toBe("e3");
    expect(state.engineStart).toBe("e3");
    state = reduce(state, { type: "engineTabs", tabs: restored });
    expect(state.space).toBe("work");
    // Chrome shows it: nothing more to wait for.
    state = reduce(state, {
      type: "engineTabs",
      tabs: [tab(1, "https://a.test/"), tab(2, "https://b.test/"), tab(3, "https://c.test/", true)],
    });
    expect(state.space).toBe("work");
    expect(state.engineStart).toBeNull();
  });

  test("when Chrome already shows a tab of the saved Space, nothing is asked", () => {
    const saved = { version: 1 as const, space: "home", tabs: [{ url: "https://a.test/", space: "home" }] };
    const state = start(begin("home"), saved, [tab(1, "https://a.test/", true)]);
    expect(state.space).toBe("home");
    expect(state.engineStart).toBeNull();
  });

  test("sound comes from Chrome's tabs", () => {
    const state = reduce(stubState(true), { type: "engineTabs", tabs: [{ ...tab(1, yt, true), audible: true, muted: true }] });
    expect(currentSpace(state).tabs[0]).toMatchObject({ audible: true, muted: true });
  });
});

describe("a Chromium that keeps no session (macOS)", () => {
  const icon = "data:image/png;base64,iVBORw0KGgo=";

  test("each tab's title and icon are kept too, and anything that isn't one is dropped", () => {
    const tabs = [{ ...tab(1, "https://a.test/", true), title: "A", favicon: icon }];
    const state = reduce(stubState(true), { type: "engineTabs", tabs });
    expect(snapshotSession(state).tabs).toEqual([{ url: "https://a.test/", space: state.space }]);
    const saved = snapshotSession(state, true);
    expect(saved.tabs).toEqual([{ url: "https://a.test/", space: state.space, title: "A", icon }]);
    expect(parseSession(JSON.stringify(saved))).toEqual(saved);
    const broken = { ...saved, tabs: [{ url: "https://a.test/", space: "home", title: 4, icon: "https://a.test/i.png" }] };
    expect(parseSession(JSON.stringify(broken)).tabs).toEqual([{ url: "https://a.test/", space: "home" }]);
  });

  test("web pages open again, the shown Space's last seen one first", () => {
    const saved: SavedSession = {
      version: 1,
      space: "work",
      tabs: [
        { url: "https://a.test/", space: "home", seen: 9 },
        { url: "https://b.test/", space: "work", seen: 2, title: "B", icon },
        { url: "https://c.test/", space: "work", seen: 5 },
        { url: "javascript:alert(1)", space: "work", seen: 8 },
      ],
    };
    expect(reopenedTabs(saved).map(({ url, front }) => [url, front])).toEqual([
      ["https://a.test/", false],
      ["https://b.test/", false],
      ["https://c.test/", true],
    ]);
    expect(reopenedTabs(saved)[1]).toMatchObject({ title: "B", icon });
    // An empty Space was shown: nothing goes in front of it.
    expect(reopenedTabs({ ...saved, space: "empty" }).some(({ front }) => front)).toBe(false);
  });

  test("a title that keeps changing is written now and then, and never holds back a new tab", async () => {
    const written: SavedSession[] = [];
    const saver = sessionSaver((session) => written.push(session), 5, 60_000);
    const session = (title: string, ...urls: string[]): SavedSession =>
      ({ version: 1, space: "home", tabs: urls.map((url) => ({ url, space: "home", title })) });
    saver.save(session("1", "https://a.test/"));
    await Bun.sleep(20);
    saver.save(session("2", "https://a.test/"));
    await Bun.sleep(20);
    expect(written).toHaveLength(1);
    saver.save(session("3", "https://a.test/", "https://b.test/"));
    await Bun.sleep(20);
    expect(written.at(-1)).toEqual(session("3", "https://a.test/", "https://b.test/"));
    saver.save(session("4", "https://a.test/", "https://b.test/"));
    saver.flush();
    expect(written.at(-1)?.tabs[0]?.title).toBe("4");
  });
});
