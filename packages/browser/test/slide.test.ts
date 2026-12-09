import { describe, expect, test } from "bun:test";
import { FLOAT_INSET, SIDEBAR_WIDTH } from "../src/shell/Sidebar.tsx";
import { GUTTER, HIDE_MS, OFF, SHOW_MS, sidebarLayout } from "../src/shell/slide.ts";

describe("sidebarLayout", () => {
  test("pinned: beside the page, which starts after it", () => {
    expect(sidebarLayout("pinned", "pinned", true)).toEqual({
      look: "pinned",
      left: 0,
      drawn: true,
      pageLeft: SIDEBAR_WIDTH,
      ms: SHOW_MS,
    });
  });

  test("hiding a pinned sidebar slides it away first; the page widens once it is gone", () => {
    const sliding = sidebarLayout("hidden", "pinned", true);
    expect(sliding).toMatchObject({ look: "pinned", left: OFF, drawn: true, ms: HIDE_MS });
    expect(sliding.pageLeft).toBe(SIDEBAR_WIDTH);
    const gone = sidebarLayout("hidden", "hidden", true);
    expect(gone).toMatchObject({ look: "floating", left: OFF, drawn: false, pageLeft: GUTTER });
  });

  test("showing a pinned sidebar narrows the page at once, from hidden or a peek", () => {
    expect(sidebarLayout("pinned", "hidden", true).pageLeft).toBe(SIDEBAR_WIDTH);
    expect(sidebarLayout("pinned", "peek", true)).toMatchObject({ look: "pinned", left: 0 });
  });

  test("a peek floats out and back without moving the page", () => {
    expect(sidebarLayout("peek", "hidden", true)).toEqual({
      look: "floating",
      left: 0,
      drawn: true,
      pageLeft: GUTTER,
      ms: SHOW_MS,
    });
    const back = sidebarLayout("hidden", "peek", true);
    expect(back).toMatchObject({ look: "floating", left: OFF, drawn: true, pageLeft: GUTTER, ms: HIDE_MS });
  });

  test("off the window is past the floating sidebar and its inset", () => {
    expect(OFF + SIDEBAR_WIDTH + 2 * FLOAT_INSET).toBeLessThan(0);
  });

  test("a host without motion gets no transition", () => {
    expect(sidebarLayout("peek", "hidden", false).ms).toBeUndefined();
    expect(sidebarLayout("hidden", "hidden", false).ms).toBeUndefined();
  });
});
