import { describe, expect, test } from "bun:test";
import type { EngineTab } from "../src/bridge/protocol.ts";
import { parseEngineLine } from "../src/bridge/protocol.ts";
import { tabId } from "../src/state/engine-tabs.ts";
import { splitOf } from "../src/state/panes.ts";
import { currentSpace, reduce } from "../src/state/reduce.ts";
import { parseSession, restoredPlaces, restoredSplits, snapshotSession } from "../src/state/session.ts";
import {
  fitLayout,
  glanceRect,
  layoutHandles,
  layoutRects,
  MAIN,
  MIN_SHARE,
  nextPage,
  pagesIn,
  resizeSplit,
  type SplitLayout,
  swapPages,
  wholePage,
} from "../src/state/split.ts";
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

/** Chrome's tabs with windows 2 and 3 as panes, through the bridge, onto `state`. */
function chrome(state: BrowserState, tabs: EngineTab[]): BrowserState {
  const windows = [
    { id: 1, role: "main", socket: "/run/t/page.sock", focused: true },
    { id: 2, role: "pane", socket: "/run/t/page.sock-2", focused: false },
    { id: 3, role: "pane", socket: "/run/t/page.sock-3", focused: false },
  ];
  const message = parseEngineLine(JSON.stringify({ type: "tabs", tabs, windows }));
  if (message?.type !== "tabs") throw new Error("not tabs");
  return reduce(state, { type: "engineTabs", tabs: message.tabs });
}

describe("split view's layout", () => {
  test("a new pane splits the roomiest page: two side by side, a third under the second, a fourth under the first", () => {
    const two = fitLayout(undefined, [MAIN, "a"]);
    expect(two?.tree).toEqual({ dir: "row", parts: [{ page: MAIN }, { page: "a" }], sizes: [0.5, 0.5] });
    const three = fitLayout(two ?? undefined, [MAIN, "a", "b"]);
    expect(three?.tree).toEqual({
      dir: "row",
      parts: [{ page: MAIN }, { dir: "column", parts: [{ page: "a" }, { page: "b" }], sizes: [0.5, 0.5] }],
      sizes: [0.5, 0.5],
    });
    const four = fitLayout(three ?? undefined, [MAIN, "a", "b", "c"]);
    expect(four && pagesIn(four.tree)).toEqual([MAIN, "c", "a", "b"]);
    // A page that goes takes its container with it when one page is left there.
    expect(fitLayout(three ?? undefined, [MAIN, "b"])?.tree).toEqual({ dir: "row", parts: [{ page: MAIN }, { page: "b" }], sizes: [0.5, 0.5] });
    expect(fitLayout(three ?? undefined, [MAIN])).toBeNull();
  });

  test("rectangles fill the area in whole pixels, with the gap between them as handles", () => {
    const layout = fitLayout(undefined, [MAIN, "a", "b"]) as SplitLayout;
    const rects = layoutRects(layout, 1000, 600, 8);
    expect(rects).toEqual([
      { page: MAIN, x: 0, y: 0, width: 496, height: 600 },
      { page: "a", x: 504, y: 0, width: 496, height: 296 },
      { page: "b", x: 504, y: 304, width: 496, height: 296 },
    ]);
    expect(layoutHandles(layout, 1000, 600, 8)).toEqual([
      { x: 496, y: 0, width: 8, height: 600, path: [], index: 0, dir: "row", span: 992 },
      { x: 504, y: 296, width: 496, height: 8, path: [1], index: 0, dir: "column", span: 592 },
    ]);
  });

  test("a drag moves a handle, never past the smallest share", () => {
    const layout = fitLayout(undefined, [MAIN, "a", "b"]) as SplitLayout;
    const wider = resizeSplit(layout, [], 0, 0.15);
    expect("sizes" in wider.tree && wider.tree.sizes[0]).toBeCloseTo(0.65);
    const far = resizeSplit(layout, [1], 0, 5);
    expect("dir" in far.tree && "sizes" in far.tree.parts[1]! && far.tree.parts[1].sizes).toEqual([1 - MIN_SHARE, MIN_SHARE]);
    // A handle that isn't there changes nothing.
    expect(resizeSplit(layout, [0], 0, 0.1)).toBe(layout);
  });

  test("any two pages swap places, one can take the whole page and give it back", () => {
    const layout = fitLayout(undefined, [MAIN, "a", "b"]) as SplitLayout;
    const swapped = swapPages(layout, MAIN, "b");
    expect(pagesIn(swapped.tree)).toEqual(["b", "a", MAIN]);
    expect(nextPage(layout, "b")).toBe(MAIN);
    const whole = wholePage(layout, "a");
    expect(layoutRects(whole, 800, 500, 8)).toEqual([{ page: "a", x: 0, y: 0, width: 800, height: 500 }]);
    expect(layoutHandles(whole, 800, 500, 8)).toEqual([]);
    expect(wholePage(whole, null)).toEqual({ tree: layout.tree });
  });

  test("the Glance is a centred card with room for its buttons beside it", () => {
    const card = glanceRect(1100, 800);
    expect(card.width).toBe(800);
    expect(card.x + card.width + 46).toBeLessThanOrEqual(1100);
    expect(card.y).toBeGreaterThan(0);
    expect(card.y + card.height).toBeLessThan(800);
  });

  test("the shell keeps each Space's layout as Chrome's panes come and go, and its actions change it", () => {
    let state = chrome({ ...stubState(), engine: true }, [engineTab(1, 1, true), engineTab(2, 2, true), engineTab(3, 3, true)]);
    const space = currentSpace(state);
    expect(space.split && pagesIn(space.split.tree)).toEqual([MAIN, tabId(2), tabId(3)]);
    state = reduce(state, { type: "swapPages", a: MAIN, b: tabId(3) });
    state = reduce(state, { type: "resizeSplit", path: [], index: 0, by: 0.1 });
    expect(pagesIn(currentSpace(state).split!.tree)).toEqual([tabId(3), tabId(2), MAIN]);
    state = reduce(state, { type: "wholePage", page: tabId(2) });
    expect(currentSpace(state).split?.whole).toBe(tabId(2));
    // The keys to another page bring it into view.
    state = reduce(state, { type: "focusPane", tab: tabId(3) });
    expect(currentSpace(state).split?.whole).toBe(tabId(3));
    // A pane goes back to the main window: the layout closes up; the last one: no split.
    state = chrome(state, [engineTab(1, 1, true), engineTab(2, 2, true), engineTab(3, 1)]);
    expect(splitOf(currentSpace(state))?.tree).toEqual({ dir: "column", parts: [{ page: tabId(2) }, { page: MAIN }], sizes: [0.5, 0.5] });
    state = chrome(state, [engineTab(1, 1, true), engineTab(2, 1), engineTab(3, 1)]);
    expect(currentSpace(state).split).toBeUndefined();
  });

  test("the session keeps splits by address, and a restart makes them again once Chrome shows the panes", () => {
    const state = chrome({ ...stubState(), engine: true }, [engineTab(1, 1, true), engineTab(2, 2, true), engineTab(3, 3, true)]);
    const saved = parseSession(JSON.stringify(snapshotSession(state)));
    const space = currentSpace(state).id;
    expect(saved.splits?.[0]?.space).toBe(space);
    expect(pagesIn(saved.splits![0]!.layout.tree)).toEqual([MAIN, "https://example.com/2", "https://example.com/3"]);
    // After a restart Chrome has the tabs in its main window, with new ids.
    const restarted = [engineTab(11, 1, true), engineTab(12, 1), engineTab(13, 1)].map((tab, i) => ({ ...tab, url: `https://example.com/${i + 1}` }));
    const places = restoredPlaces(saved, restarted, [space]);
    const splits = restoredSplits(saved, restarted, places);
    expect(splits).toHaveLength(1);
    expect(pagesIn(splits[0]!.layout.tree)).toEqual([MAIN, tabId(12), tabId(13)]);
    let next = reduce({ ...stubState(), engine: true }, { type: "engineTabs", tabs: restarted, homes: places });
    next = reduce(next, { type: "restoreSplits", splits });
    expect(next.splitsWaiting).toHaveLength(1);
    // The session keeps a split still waiting.
    expect(snapshotSession(next).splits).toHaveLength(1);
    // One pane in: still waiting; both: the layout is the Space's.
    next = chrome(next, [engineTab(11, 1, true), { ...engineTab(12, 2), url: "https://example.com/2" }, { ...engineTab(13, 1), url: "https://example.com/3" }]);
    expect(next.splitsWaiting).toHaveLength(1);
    next = chrome(next, [engineTab(11, 1, true), { ...engineTab(12, 2), url: "https://example.com/2" }, { ...engineTab(13, 3), url: "https://example.com/3" }]);
    expect(next.splitsWaiting).toBeUndefined();
    expect(currentSpace(next).split).toEqual(splits[0]!.layout);
  });
});
