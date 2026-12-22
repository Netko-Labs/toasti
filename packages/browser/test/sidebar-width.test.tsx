/** The sidebar's width: automatic, dragged by its edge (`shell/SidebarGrip.tsx`), by keys, and kept. */
import { describe, expect, test } from "bun:test";
import { type KeyDownInfo, type NativeEvent, type NativeTransport, render } from "@mirinjs/metal";
import { panelPlace } from "../src/shell/panel-place.ts";
import { FLOAT_INSET } from "../src/shell/lights.ts";
import { SidebarGrip, widthKeyStep } from "../src/shell/SidebarGrip.tsx";
import { sidebarLayout } from "../src/shell/slide.ts";
import { commandItems } from "../src/state/commands.ts";
import { reduce } from "../src/state/reduce.ts";
import { settingsSections } from "../src/state/settings-page.ts";
import {
  draggedSidebar,
  floatingSidebarWidth,
  MAX_SIDEBAR_WIDTH,
  MIN_SIDEBAR_WIDTH,
  parseSidebarWidth,
  pinnedSidebarWidth,
  SIDEBAR_WIDTH,
  widestSidebar,
} from "../src/state/sidebar-width.ts";
import { stubState } from "../src/state/stub.ts";
import type { Action, SidebarSide } from "../src/state/types.ts";

describe("the widths", () => {
  test("a picked width is drawn as picked, less only while the window has no room for a page", () => {
    expect(pinnedSidebarWidth(1400, true, 330)).toBe(330);
    expect(pinnedSidebarWidth(1400, false, 330)).toBe(330);
    expect(pinnedSidebarWidth(700, true, 330)).toBe(280);
    expect(pinnedSidebarWidth(500, true, 330)).toBe(MIN_SIDEBAR_WIDTH);
    expect(pinnedSidebarWidth(1000, true, null)).toBe(230);
    expect(floatingSidebarWidth(330)).toBe(330);
    expect(floatingSidebarWidth(null)).toBe(SIDEBAR_WIDTH);
  });

  test("a drag stops at both ends, and hides the sidebar far enough in", () => {
    expect(draggedSidebar(300.4, 1400)).toBe(300);
    expect(draggedSidebar(900, 1400)).toBe(MAX_SIDEBAR_WIDTH);
    expect(draggedSidebar(900, 760)).toBe(widestSidebar(760));
    expect(draggedSidebar(150, 1400)).toBe(MIN_SIDEBAR_WIDTH);
    expect(draggedSidebar(100, 1400)).toBe("hide");
  });

  test("the file's width is a number in range, or automatic", () => {
    expect(parseSidebarWidth(300)).toBe(300);
    expect(parseSidebarWidth(4000)).toBe(MAX_SIDEBAR_WIDTH);
    for (const wrong of [undefined, null, "300", Number.NaN, {}]) expect(parseSidebarWidth(wrong)).toBeNull();
  });

  test("a wide sidebar still slides wholly off the window, and the colour panel stands past it", () => {
    for (const [mode, held] of [["hidden", "pinned"], ["hidden", "hidden"], ["hidden", "peek"]] as const) {
      expect(sidebarLayout(mode, held, true, 420, 420).offset + 420 + 2 * FLOAT_INSET).toBeLessThan(0);
    }
    expect(sidebarLayout("pinned", "pinned", true, 420, 420).pageStart).toBe(420);
    const at = { side: "left", windowWidth: 1400, windowHeight: 900, sidebarWidth: 400 } as const;
    expect(panelPlace({ ...at, sidebar: "pinned" }).offset).toBe(412);
    expect(panelPlace({ ...at, sidebar: "floating" }).offset).toBe(412 + 2 * FLOAT_INSET);
  });

  test("the arrows widen it towards the page, on either side", () => {
    const key = (name: string, held: Partial<KeyDownInfo> = {}): KeyDownInfo => ({ key: name, ctrl: false, alt: false, shift: false, meta: false, repeat: false, ...held });
    expect(widthKeyStep("left", key("right"))).toBe(10);
    expect(widthKeyStep("right", key("right"))).toBe(-10);
    expect(widthKeyStep("right", key("left", { shift: true }))).toBe(40);
    expect(widthKeyStep("left", key("up"))).toBeNull();
    expect(widthKeyStep("left", key("right", { meta: true }))).toBeNull();
  });
});

describe("Settings and the command bar", () => {
  test("pick a width and go back to automatic", () => {
    let state = stubState();
    const row = () => {
      const found = settingsSections(state, { platform: "mac", features: new Set(), agents: null, chromium: "1" })
        .flatMap((s) => s.groups.flatMap((g) => g.rows))
        .find((r) => r.id === "sidebarWidth");
      if (found?.control.kind !== "choice") throw new Error("the width is a choice");
      return { ...found, control: found.control };
    };
    const reset = () => {
      const open = reduce(reduce(state, { type: "openCommand", newTab: false }), { type: "query", text: "sidebar width" });
      return commandItems(open, "mac").find((item) => item.id === "sidebarWidth");
    };
    expect(row().control.value).toBe("auto");
    expect(reset()).toBeUndefined();
    state = reduce(state, row().control.pick("wide"));
    expect(row().control.value).toBe("wide");
    state = reduce(state, { type: "setPrefs", prefs: { sidebarWidth: 287 } });
    expect(row().control.value).toBeNull();
    expect(row().note).toContain("287 px");
    state = reduce(state, reset()?.action ?? { type: "closeCommand" });
    expect(state.prefs.sidebarWidth).toBeNull();
  });
});

describe("the grip", () => {
  async function grip(side: SidebarSide) {
    const listeners: Array<(event: NativeEvent) => void> = [];
    const sent: string[] = [];
    const transport: NativeTransport = {
      send: (line) => void sent.push(line),
      onEvent: (listener) => void listeners.push(listener),
      onClose() {},
      simulate() {},
      close() {},
    };
    const actions: Action[] = [];
    const drafts: (number | null)[] = [];
    const root = render(
      <SidebarGrip width={250} windowWidth={1200} side={side} dispatch={(a) => actions.push(a)} onDraft={(w) => drafts.push(w)} keys={{ current: null }} />,
      transport,
    );
    await Bun.sleep(20);
    const tree = sent.findLast((line) => line.startsWith('{"type"')) ?? "";
    const nodeId = /"id":"(\d+)"[^{}]*"onPointer":true/.exec(tree)?.[1];
    if (!nodeId) throw new Error(`no pointer view in ${tree}`);
    const point = (phase: "down" | "move" | "up", x: number): void => {
      for (const listener of listeners) listener({ type: "pointer", nodeId, phase, x, y: 300 } as NativeEvent);
    };
    return { actions, drafts, point, done: () => root.unmount() };
  }

  test("a drag shows each width and keeps the last when the button lifts, mirrored on the right", async () => {
    for (const [side, to] of [["left", 330], ["right", 170]] as const) {
      const { actions, drafts, point, done } = await grip(side);
      point("down", 250);
      point("move", 251);
      point("move", 290);
      point("move", to);
      expect(actions).toEqual([]);
      point("up", to);
      expect(drafts.at(-1)).toBeNull();
      expect(drafts).toContain(330);
      expect(actions).toEqual([{ type: "setPrefs", prefs: { sidebarWidth: 330 } }]);
      done();
    }
  });

  test("dragged in past the least width it hides, once, and keeps the width it had", async () => {
    const { actions, drafts, point, done } = await grip("left");
    point("down", 250);
    point("move", 90);
    point("move", 60);
    point("up", 60);
    expect(actions).toEqual([{ type: "toggleSidebar" }]);
    expect(drafts.at(-1)).toBeNull();
    done();
  });

  test("a click changes nothing; a second one soon after goes back to automatic", async () => {
    const { actions, point, done } = await grip("left");
    point("down", 250);
    point("up", 250);
    expect(actions).toEqual([]);
    point("down", 250);
    point("up", 250);
    expect(actions).toEqual([{ type: "setPrefs", prefs: { sidebarWidth: null } }]);
    done();
  });
});
