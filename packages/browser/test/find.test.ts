import { describe, expect, test } from "bun:test";
import { engineCommands } from "../src/bridge/commands.ts";
import { type EngineTab, parseEngineLine } from "../src/bridge/protocol.ts";
import { findLabel } from "../src/state/find.ts";
import { reduce } from "../src/state/reduce.ts";
import { stubState } from "../src/state/stub.ts";
import type { Action, BrowserState } from "../src/state/types.ts";

const tab = (id: number, active = false): EngineTab => ({
  id,
  window: 1,
  title: "",
  url: `https://t${id}.test/`,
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

function run(state: BrowserState, actions: Action[]): { state: BrowserState; sent: unknown[] } {
  const sent: unknown[] = [];
  for (const action of actions) {
    sent.push(...engineCommands(state, action));
    state = reduce(state, action);
  }
  return { state, sent };
}

describe("find in page", () => {
  const start = reduce(stubState(true), { type: "engineTabs", tabs: [tab(1, true), tab(2)] });

  test("typing finds in the shown tab, Enter and ❖G step, Escape stops", () => {
    const { state, sent } = run(start, [
      { type: "openFind" },
      { type: "findQuery", text: "toast" },
      { type: "findResult", tab: "e1", matches: 4, active: 1, final: true },
      { type: "findStep", by: 1 },
      { type: "findStep", by: -1 },
    ]);
    expect(state.find).toMatchObject({ tab: "e1", query: "toast", matches: 4, active: 1, done: true });
    expect(findLabel(state.find!)).toBe("1 of 4");
    expect(sent).toEqual([
      { type: "find", tab: 1, text: "toast" },
      { type: "find", tab: 1, text: "toast", forward: true },
      { type: "find", tab: 1, text: "toast", forward: false },
    ]);
    const closed = run(state, [{ type: "closeFind" }]);
    expect(closed.state.find).toBeNull();
    expect(closed.sent).toEqual([{ type: "stopFind", tab: 1 }]);
  });

  test("an empty field stops finding; no matches says so once Chrome is done", () => {
    const { state, sent } = run(start, [
      { type: "openFind" },
      { type: "findQuery", text: "zz" },
      { type: "findResult", tab: "e1", matches: 0, active: 0, final: true },
    ]);
    expect(findLabel(state.find!)).toBe("No matches");
    const cleared = run(state, [{ type: "findQuery", text: "" }]);
    expect(cleared.sent).toEqual([{ type: "stopFind", tab: 1 }]);
    expect(findLabel(cleared.state.find!)).toBe("");
    expect(sent[0]).toEqual({ type: "find", tab: 1, text: "zz" });
  });

  test("showing another tab closes the bar and stops finding in the old one", () => {
    const { state, sent } = run(start, [
      { type: "openFind" },
      { type: "findQuery", text: "a" },
      { type: "activate", tab: "e2" },
    ]);
    expect(state.find).toBeNull();
    expect(sent.slice(1)).toEqual([
      { type: "stopFind", tab: 1 },
      { type: "activate", tab: 2 },
    ]);
  });

  test("answers for another tab are ignored, and Chrome's line is read", () => {
    const { state } = run(start, [{ type: "openFind" }, { type: "findResult", tab: "e2", matches: 9, active: 2, final: true }]);
    expect(state.find?.matches).toBe(0);
    expect(parseEngineLine('{"type":"findResult","tab":3,"matches":2,"active":1,"final":true}')).toEqual({
      type: "findResult",
      tab: 3,
      matches: 2,
      active: 1,
      final: true,
    });
  });
});
