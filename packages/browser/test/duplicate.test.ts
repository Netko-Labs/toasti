import { describe, expect, test } from "bun:test";
import { engineCommands } from "../src/bridge/commands.ts";
import type { EngineTab } from "../src/bridge/protocol.ts";
import { currentSpace, reduce } from "../src/state/reduce.ts";
import { stubState } from "../src/state/stub.ts";
import type { BrowserState } from "../src/state/types.ts";

const tab = (id: number, url: string, active = false): EngineTab => ({
  id,
  window: 1,
  title: `Tab ${id}`,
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

const tabs = (state: BrowserState, tabs: EngineTab[]) => reduce(state, { type: "engineTabs", tabs, at: 1 });
const ids = (state: BrowserState) => currentSpace(state).tabs.map((t) => t.id);

describe("a duplicated tab", () => {
  test("is listed beside its original, not at the end", () => {
    let state = tabs({ ...stubState(true), engine: true }, [tab(1, "https://a.example/", true), tab(2, "https://b.example/"), tab(3, "https://c.example/")]);
    expect(ids(state)).toEqual(["e1", "e2", "e3"]);
    expect(engineCommands(state, { type: "duplicateTab", tab: "e1" })).toEqual([{ type: "duplicate", tab: 1 }]);
    state = reduce(state, { type: "duplicateTab", tab: "e1" });
    expect(state.duplicating).toEqual(["e1"]);
    // Chrome reports the copy, shown, after the original in its own strip.
    state = tabs(state, [tab(1, "https://a.example/"), tab(4, "https://a.example/", true), tab(2, "https://b.example/"), tab(3, "https://c.example/")]);
    expect(ids(state)).toEqual(["e1", "e4", "e2", "e3"]);
    expect(currentSpace(state).active).toBe("e4");
    expect(state.duplicating).toBeUndefined();
    // Another new tab goes to the end, as before.
    state = tabs(state, [tab(1, "https://a.example/"), tab(4, "https://a.example/", true), tab(2, "https://b.example/"), tab(3, "https://c.example/"), tab(5, "https://d.example/")]);
    expect(ids(state)).toEqual(["e1", "e4", "e2", "e3", "e5"]);
  });

  test("an original that closes stops waiting", () => {
    let state = tabs({ ...stubState(true), engine: true }, [tab(1, "https://a.example/", true), tab(2, "https://b.example/")]);
    state = reduce(state, { type: "duplicateTab", tab: "e2" });
    state = tabs(state, [tab(1, "https://a.example/", true)]);
    expect(state.duplicating).toBeUndefined();
  });
});
