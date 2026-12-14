import { describe, expect, test } from "bun:test";
import { panesOf, splitTheseActions, splitWithActions, splitWithChoices } from "../src/state/panes.ts";
import { activeTab, currentSpace, reduce } from "../src/state/reduce.ts";
import { stubState } from "../src/state/stub.ts";
import type { Action, BrowserState } from "../src/state/types.ts";

const run = (state: BrowserState, actions: Action[]): BrowserState => actions.reduce(reduce, state);

describe("the tab menu's Split with ›", () => {
  test("lists the Space's other tabs that can split, the shown page first, never Toasti's own pages", () => {
    const state = stubState();
    const space = currentSpace(state);
    const shown = activeTab(state)!;
    const other = space.tabs.find((t) => t.id !== shown.id && !t.url.startsWith("toasti:"))!;
    const choices = splitWithChoices(space, other, shown, false);
    expect(choices[0]?.id).toBe(shown.id);
    expect(choices.map((t) => t.id)).not.toContain(other.id);
    expect(choices.every((t) => !t.url.startsWith("toasti:"))).toBe(true);
  });

  test("picking a tab shows the two side by side, the shown page keeping its place", () => {
    const state = stubState();
    const space = currentSpace(state);
    const shown = activeTab(state)!;
    const [a, b] = space.tabs.filter((t) => t.id !== shown.id && !t.url.startsWith("toasti:"));
    // The shown page picked: the right-clicked tab beside it, as "Open in split" did.
    expect(splitWithActions(a!.id, shown.id, shown.id)).toEqual([{ type: "splitWith", tab: a!.id }]);
    // Two others: the right-clicked one shown, the other beside it.
    const next = run(state, splitWithActions(a!.id, b!.id, shown.id));
    expect(activeTab(next)?.id).toBe(a!.id);
    expect(panesOf(currentSpace(next)).panes.map((t) => t.id)).toEqual([b!.id]);
    expect(next.overlay).toBeNull();
  });

  test("with a split, only the shown page offers it (room for one more); a pane offers none", () => {
    const state = stubState();
    const shown = activeTab(state)!;
    const others = currentSpace(state).tabs.filter((t) => t.id !== shown.id && !t.url.startsWith("toasti:"));
    const split = run(state, [{ type: "splitWith", tab: others[0]!.id }]);
    const space = currentSpace(split);
    const pane = space.tabs.find((t) => t.id === others[0]!.id)!;
    expect(splitWithChoices(space, pane, activeTab(split), false)).toEqual([]);
    expect(splitWithChoices(space, space.tabs.find((t) => t.id === others[1]!.id)!, activeTab(split), false)).toEqual([]);
    expect(splitWithChoices(space, activeTab(split)!, activeTab(split), false).length).toBeGreaterThan(0);
  });

  test("the menu opens its list and closes with the pick", () => {
    const state = stubState();
    const tab = currentSpace(state).tabs[1]!;
    const open = run(state, [{ type: "openTabMenu", tab: tab.id, x: 10, y: 10 } as Action, { type: "tabMenuSplit" }]);
    expect(open.overlay).toMatchObject({ kind: "tabMenu", splitting: true });
  });

  test("Split these: two to four selected tabs side by side, the first shown", () => {
    const state = stubState();
    const ids = currentSpace(state).tabs.filter((t) => !t.url.startsWith("toasti:")).map((t) => t.id);
    expect(splitTheseActions(currentSpace(state), ids.slice(0, 1), false)).toEqual([]);
    expect(splitTheseActions(currentSpace(state), ids.slice(0, 5), false)).toEqual([]);
    const next = run(state, splitTheseActions(currentSpace(state), ids.slice(0, 3), false));
    expect(activeTab(next)?.id).toBe(ids[0]!);
    expect(panesOf(currentSpace(next)).panes.map((t) => t.id).sort()).toEqual(ids.slice(1, 3).sort());
  });
});
