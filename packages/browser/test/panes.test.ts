import { describe, expect, test } from "bun:test";
import { engineCommands } from "../src/bridge/commands.ts";
import { ENABLED_FEATURES } from "../src/bridge/engine.ts";
import { type EngineTab, parseEngineLine } from "../src/bridge/protocol.ts";
import { tabId } from "../src/state/engine-tabs.ts";
import { focusPaneItems, keyedPage, keyedTab, MAX_PANES, paneItems, panesOf, paneToFocus, splitItems, splitOf } from "../src/state/panes.ts";
import { handleKeyStep } from "../src/shell/Split.tsx";
import { glanceKeepKeys } from "../src/shell/Glance.tsx";
import { livePassKeys } from "../src/shell/pass-keys.ts";
import { keyAction } from "../src/shell/Shell.tsx";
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

  test("a Glance whose window Chrome makes a pane moves beside the page", () => {
    const before = fromChrome([engineTab(1, 1, true), engineTab(4, 1), engineTab(3, 5, true)]);
    expect(panesOf(currentSpace(before)).glance?.id).toBe(tabId(3));
    // Chrome sends the tabs again after `pane` on a glance's tab: the same window, now a pane.
    const message = parseEngineLine(
      JSON.stringify({
        type: "tabs",
        tabs: [engineTab(1, 1, true), engineTab(4, 1), engineTab(3, 5, true)],
        windows: windows.map((w) => (w.id === 5 ? { ...w, role: "pane" } : w)),
      }),
    );
    if (message?.type !== "tabs") throw new Error("not tabs");
    const after = reduce(before, { type: "engineTabs", tabs: message.tabs });
    const { panes, glance } = panesOf(currentSpace(after));
    expect(glance).toBeNull();
    expect(panes.map((tab) => tab.id)).toEqual([tabId(3)]);
  });

  test("the command bar splits, swaps, unsplits and handles a Glance", () => {
    const state = fromChrome([engineTab(1, 1, true), engineTab(4, 1), engineTab(2, 2), engineTab(3, 5)]);
    const space = currentSpace(state);
    const shown = space.tabs.find((tab) => tab.id === tabId(1)) ?? null;
    const items = paneItems(space, shown, false);
    expect(items.map((item) => item.id)).toEqual(["splitWith", "swapPages", "wholePage", "unsplit", "glanceClose", "glanceKeep", "glancePane"]);
    const split = items.find((item) => item.id === "splitWith");
    expect(split?.action).toEqual({ type: "openCommand", newTab: false, mode: "split" });
    // "Split view with…" lists the tabs not shown yet, each put beside the page.
    expect(splitItems(space, shown, true, "").map((item) => item.action)).toEqual([{ type: "splitWith", tab: tabId(4) }]);
    expect(splitItems(space, shown, true, "nothing like it")).toEqual([]);
    // Four pages at most.
    expect(MAX_PANES).toBe(4);
  });

  test("each action is the bridge commands that move tabs between Chrome's windows", () => {
    const state = fromChrome([engineTab(1, 1, true), engineTab(4, 1), engineTab(2, 2), engineTab(3, 5)]);
    expect(engineCommands(state, { type: "splitWith", tab: tabId(4) })).toEqual([{ type: "pane", tab: 4 }]);
    expect(engineCommands(state, { type: "unsplit", tabs: [tabId(2)] })).toEqual([{ type: "unpane", tab: 2 }]);
    // Swapping is the shell's: Chrome's windows stay as they are.
    expect(engineCommands(state, { type: "swapPages", a: "main", b: tabId(2) })).toEqual([]);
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

  test("the keys go to the next or previous page shown at once, round, or to one by name", () => {
    // The pane (window 2) has the keys.
    const state = fromChrome([engineTab(1, 1, true), engineTab(4, 1), engineTab(2, 2), engineTab(3, 5)]);
    const space = currentSpace(state);
    const shown = space.tabs.find((tab) => tab.id === tabId(1)) ?? null;
    expect(keyedPage(space, shown)?.id).toBe(tabId(2));
    expect(paneToFocus(space, shown, { by: 1 })).toBe(tabId(3));
    expect(paneToFocus(space, shown, { by: -1 })).toBe(tabId(1));
    expect(paneToFocus(space, shown, { tab: tabId(1) })).toBe(tabId(1));
    // A tab in no pane isn't one.
    expect(paneToFocus(space, shown, { tab: tabId(4) })).toBeNull();
    const focused = reduce(state, { type: "focusPane", by: 1 });
    expect(focused.paneFocus).toEqual({ tab: tabId(3), n: 1 });
    // Again: the page area gives the keys again, even to the same page.
    expect(reduce(focused, { type: "focusPane", tab: tabId(3) }).paneFocus).toEqual({ tab: tabId(3), n: 2 });
    // Nothing for Chrome to do: mirin tells the window it has the keys.
    expect(engineCommands(state, { type: "focusPane", by: 1 })).toEqual([]);
    // The command bar offers every other page, the next with its key.
    const items = focusPaneItems(space, shown, "dashi");
    expect(items.map((item) => [item.id, item.detail])).toEqual([
      [`focusPane:${tabId(1)}`, undefined],
      [`focusPane:${tabId(3)}`, "❖⌥→"],
    ]);
  });

  test("with one page shown there is nowhere to send the keys", () => {
    const state = fromChrome([engineTab(1, 1, true), engineTab(4, 1)]);
    const space = currentSpace(state);
    const shown = space.tabs.find((tab) => tab.id === tabId(1)) ?? null;
    expect(paneToFocus(space, shown, { by: 1 })).toBeNull();
    expect(focusPaneItems(space, shown, "linux")).toEqual([]);
    expect(reduce(state, { type: "focusPane", by: 1 }).paneFocus).toBeUndefined();
  });

  test("❖⌥→ and ❖⌥← (Ctrl+Alt elsewhere) move the keys", () => {
    const state = fromChrome([engineTab(1, 1, true)]);
    const key = { key: "right", ctrl: false, meta: true, alt: true, shift: false, repeat: false };
    expect(keyAction(state, "mac", key)).toEqual({ type: "focusPane", by: 1 });
    expect(keyAction(state, "linux", { ...key, key: "left", meta: false, ctrl: true })).toEqual({ type: "focusPane", by: -1 });
    expect(keyAction(state, "linux", { ...key, alt: false, meta: false, ctrl: true })).toBeNull();
  });

  test("the address, its buttons and a typed address follow the pane with the keys", () => {
    const state = fromChrome([engineTab(1, 1, true), engineTab(2, 2, true)]);
    expect(keyedTab(state)?.id).toBe(tabId(2));
    expect(engineCommands(state, { type: "reload" })).toEqual([{ type: "reload", tab: 2 }]);
    expect(engineCommands(state, { type: "go", text: "https://example.org/", newTab: false })).toEqual([
      { type: "go", url: "https://example.org/", tab: 2 },
    ]);
    // Showing a pane's tab gives it the keys; Chrome isn't asked to activate it.
    expect(engineCommands(state, { type: "activate", tab: tabId(2) })).toEqual([]);
    const next = reduce(state, { type: "activate", tab: tabId(2) });
    expect(next.paneFocus?.tab).toBe(tabId(2));
    expect(currentSpace(next).active).toBe(tabId(1));
  });

  test("the stub splits its own tabs, swaps, gives one the whole page, and unsplits", () => {
    let state = stubState();
    const space = currentSpace(state);
    const [first, second, third] = space.tabs.filter((tab) => tab.id !== space.active);
    if (!first || !second || !third) throw new Error("the stub has tabs");
    state = reduce(state, { type: "splitWith", tab: first.id });
    state = reduce(state, { type: "splitWith", tab: second.id });
    expect(panesOf(currentSpace(state)).panes.map((tab) => tab.id)).toEqual([first.id, second.id]);
    expect(splitOf(currentSpace(state))?.tree).toMatchObject({ dir: "row" });
    // The keys go to a pane as a press on it would.
    state = reduce(state, { type: "focusPane", tab: second.id });
    expect(keyedTab(state)?.id).toBe(second.id);
    state = reduce(state, { type: "wholePage", page: second.id });
    expect(splitOf(currentSpace(state))?.whole).toBe(second.id);
    state = reduce(state, { type: "wholePage", page: null });
    state = reduce(state, { type: "unsplit", tabs: [first.id, second.id] });
    expect(panesOf(currentSpace(state)).panes).toEqual([]);
    expect(splitOf(currentSpace(state))).toBeNull();
    // Four pages at most.
    for (const tab of space.tabs.filter((t) => t.id !== space.active)) state = reduce(state, { type: "splitWith", tab: tab.id });
    expect(panesOf(currentSpace(state)).panes.length).toBe(MAX_PANES - 1);
  });

  test("❖\\ opens “Split view with…”, and a handle with the keyboard moves along its arrows", () => {
    const state = stubState();
    expect(keyAction(state, "linux", { key: "\\", ctrl: true, alt: false, shift: false, meta: false, repeat: false })).toEqual({
      type: "openCommand",
      newTab: false,
      mode: "split",
    });
    const key = (name: string, shift = false) => ({ key: name, shift, ctrl: false, alt: false, meta: false });
    expect(handleKeyStep("row", key("right"))).toBeCloseTo(0.05);
    expect(handleKeyStep("row", key("left", true))).toBeCloseTo(-0.2);
    expect(handleKeyStep("row", key("up"))).toBeNull();
    expect(handleKeyStep("column", key("down"))).toBeCloseTo(0.05);
  });

  test("a Glance: Escape puts it away, ❖↩ keeps it as a tab, and its button makes it a pane (on the stub too)", () => {
    let state = reduce(stubState(), { type: "glance", url: "https://example.org/read", from: currentSpace(stubState()).active ?? undefined });
    const glance = panesOf(currentSpace(state)).glance;
    if (!glance) throw new Error("a Glance");
    const key = (name: string, ctrl = false) => ({ key: name, ctrl, alt: false, shift: false, meta: false, repeat: false });
    expect(keyAction(state, "linux", key("escape"))).toEqual({ type: "close", tab: glance.id });
    expect(keyAction(state, "linux", key("enter", true))).toEqual({ type: "keepGlance", tab: glance.id });
    expect(keyAction(state, "linux", key("enter"))).toBeNull();
    // Escape puts a menu away before the Glance.
    const withMenu = reduce(state, { type: "openTabMenu", tab: glance.id, x: 0, y: 0 });
    expect(keyAction(withMenu, "linux", key("escape"))).toEqual({ type: "closeOverlay" });
    const kept = reduce(state, { type: "keepGlance", tab: glance.id });
    expect(panesOf(currentSpace(kept)).glance).toBeNull();
    expect(currentSpace(kept).active).toBe(glance.id);
    state = reduce(state, { type: "glanceToPane", tab: glance.id });
    expect(panesOf(currentSpace(state)).panes.map((tab) => tab.id)).toEqual([glance.id]);
    expect(splitOf(currentSpace(state))).not.toBeNull();
  });

  test("while a Glance shows, Escape and ❖↩ skip the pages", () => {
    const state = reduce(stubState(), { type: "glance", url: "https://example.org/read", from: currentSpace(stubState()).active ?? undefined });
    expect(livePassKeys(state, "linux")).toEqual(["escape", "ctrl+enter"]);
    expect(livePassKeys(state, "dashi")).toEqual(["escape", "super+enter", "ctrl+enter"]);
    // Without one, they stay the page's.
    expect(livePassKeys(stubState(), "dashi")).toEqual([]);
    expect(glanceKeepKeys("dashi")).toEqual(["❖", "↵"]);
    expect(glanceKeepKeys("linux")).toEqual(["Ctrl", "↵"]);
  });

  test("an extension runs on the page with the keys, a pane's too", () => {
    const state = fromChrome([engineTab(1, 1, true), engineTab(2, 2, true)]);
    expect(engineCommands(state, { type: "runExtension", id: "abc" })).toEqual([{ type: "extensionAction", id: "abc", tab: 2 }]);
  });
});
