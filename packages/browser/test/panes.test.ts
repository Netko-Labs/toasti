import { describe, expect, test } from "bun:test";
import { engineCommands } from "../src/bridge/commands.ts";
import { ENABLED_FEATURES } from "../src/bridge/engine.ts";
import { type EngineTab, parseEngineLine } from "../src/bridge/protocol.ts";
import { tabId } from "../src/state/engine-tabs.ts";
import { MAX_PANES, paneItems, panesOf } from "../src/state/panes.ts";
import { currentSpace, reduce } from "../src/state/reduce.ts";
import { stubState } from "../src/state/stub.ts";
import type { BrowserState } from "../src/state/types.ts";

const engineTab = (id: number, window: number, active = false): EngineTab => ({
  id,
  window,
  title: `Tab ${id}`,
  url: `https://example.com/${id}`,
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

const windows = [
  { id: 1, role: "main", socket: "/run/t/page.sock", focused: false },
  { id: 2, role: "pane", socket: "/run/t/page.sock-3", focused: true },
  { id: 5, role: "glance", socket: "/run/t/page.sock-4", focused: false },
];

/** Chrome's tabs through the bridge, as the shell would take them. */
function fromChrome(tabs: EngineTab[]): BrowserState {
  const message = parseEngineLine(JSON.stringify({ type: "tabs", tabs, windows }));
  if (message?.type !== "tabs") throw new Error("not tabs");
  return reduce({ ...stubState(), engine: true }, { type: "engineTabs", tabs: message.tabs });
}

describe("split view and Glance", () => {
  test("each tab knows the window it shows in, and a Chrome without windows sends none", () => {
    const message = parseEngineLine(
      JSON.stringify({ type: "tabs", tabs: [engineTab(1, 1, true), engineTab(2, 2, true), engineTab(3, 5, true)], windows }),
    );
    if (message?.type !== "tabs") throw new Error("not tabs");
    const [main, pane, glance] = message.tabs;
    expect(main?.pane).toBeUndefined();
    expect(pane?.pane).toEqual({ role: "pane", socket: "/run/t/page.sock-3", focused: true });
    expect(glance?.pane).toEqual({ role: "glance", socket: "/run/t/page.sock-4", focused: false });
    const old = parseEngineLine(JSON.stringify({ type: "tabs", tabs: [engineTab(1, 1, true)] }));
    expect(old?.type === "tabs" && old.tabs[0]?.pane).toBeUndefined();
  });

  test("a Space's panes and Glance come from its tabs", () => {
    const state = fromChrome([engineTab(1, 1, true), engineTab(4, 1), engineTab(2, 2), engineTab(3, 5)]);
    const { panes, glance } = panesOf(currentSpace(state));
    expect(panes.map((tab) => tab.id)).toEqual([tabId(2)]);
    expect(glance?.id).toBe(tabId(3));
  });

  test("the command bar splits, swaps, unsplits and handles a Glance", () => {
    const state = fromChrome([engineTab(1, 1, true), engineTab(4, 1), engineTab(2, 2), engineTab(3, 5)]);
    const space = currentSpace(state);
    const shown = space.tabs.find((tab) => tab.id === tabId(1)) ?? null;
    const items = paneItems(space, shown, false);
    expect(items.map((item) => item.id)).toEqual(["splitWith", "swapPanes", "unsplit", "glanceClose", "glanceKeep", "glancePane"]);
    const split = items.find((item) => item.id === "splitWith");
    expect(split?.action).toEqual({ type: "splitWith", tab: tabId(4) });
    // Four pages at most.
    expect(MAX_PANES).toBe(4);
  });

  test("each action is the bridge commands that move tabs between Chrome's windows", () => {
    const state = fromChrome([engineTab(1, 1, true), engineTab(4, 1), engineTab(2, 2), engineTab(3, 5)]);
    expect(engineCommands(state, { type: "splitWith", tab: tabId(4) })).toEqual([{ type: "pane", tab: 4 }]);
    expect(engineCommands(state, { type: "unsplit", tabs: [tabId(2)] })).toEqual([{ type: "unpane", tab: 2 }]);
    expect(engineCommands(state, { type: "swapPanes", shown: tabId(1), pane: tabId(2) })).toEqual([
      { type: "unpane", tab: 2, activate: true },
      { type: "pane", tab: 1 },
    ]);
    expect(engineCommands(state, { type: "keepGlance", tab: tabId(3) })).toEqual([{ type: "unpane", tab: 3, activate: true }]);
    expect(engineCommands(state, { type: "glanceToPane", tab: tabId(3) })).toEqual([{ type: "pane", tab: 3 }]);
    expect(engineCommands(state, { type: "glance", url: "https://example.org/", from: tabId(1) })).toEqual([
      { type: "glance", url: "https://example.org/", tab: 1 },
    ]);
    expect(reduce({ ...state, command: { query: "" } as BrowserState["command"] }, { type: "splitWith", tab: tabId(4) }).command).toBeNull();
  });

  test("the shell turns on ⌥-click Glances", () => {
    expect(ENABLED_FEATURES).toContain("DashiAltClickGlance");
  });

  test("with the trace on, a Space with no Glance offers one of the shown page", () => {
    const state = fromChrome([engineTab(1, 1, true)]);
    const space = currentSpace(state);
    const shown = space.tabs.find((tab) => tab.id === tabId(1)) ?? null;
    expect(paneItems(space, shown, true).map((item) => item.id)).toEqual(["debugGlance"]);
    expect(paneItems(space, shown, false)).toEqual([]);
  });
});
