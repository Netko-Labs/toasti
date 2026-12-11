import { describe, expect, test } from "bun:test";
import type { EngineTab } from "../src/bridge/protocol.ts";
import { reduce } from "../src/state/reduce.ts";
import { parseSession, restoredHomes, sessionPath, snapshotSession } from "../src/state/session.ts";
import { stubState } from "../src/state/stub.ts";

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
