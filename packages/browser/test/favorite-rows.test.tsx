import { expect, test } from "bun:test";
import { type NativeTransport, render } from "@mirinjs/metal";
import { glassLook } from "../src/glass.ts";
import { Sidebar } from "../src/shell/Sidebar.tsx";
import { favoriteShelf } from "../src/shell/sidebar-fit.ts";
import { activeTab, currentSpace, reduce } from "../src/state/reduce.ts";
import { sidebarTabs } from "../src/state/spaces.ts";
import { stubState } from "../src/state/stub.ts";
import type { BrowserState } from "../src/state/types.ts";

const rows = (state: BrowserState) => sidebarTabs(currentSpace(state), state.pins).map((tab) => tab.id);
const favorite = (state: BrowserState, tab: string) => reduce(state, { type: "favorite", tab });

test("an open Favorite is one selected tile, with no second row or Pinned heading", async () => {
  const pinned = reduce({ ...stubState(), pins: [] }, { type: "pinTab", tab: "stock", pinned: true });
  const state = favorite(reduce(pinned, { type: "mute", tab: "stock", muted: true }), "stock");
  let frame = "";
  const transport: NativeTransport = {
    send(line) {
      if (line.startsWith('{"type"')) frame = line;
    },
    onEvent() {}, onClose() {}, simulate() {}, close() {},
  };
  const look = glassLook(state.glass, false, { available: false, drawing: false });
  const root = render(<Sidebar state={state} dispatch={() => {}} platform="linux" look={look} />, transport);
  await Bun.sleep(50);
  root.unmount();
  const roles: string[] = [];
  JSON.parse(frame, (key, value) => {
    if (key === "access" && value?.label === "A clear stock, start to finish") {
      roles.push(value.role);
      expect(value.selected).toBe(true);
    }
    return value;
  });
  expect(roles).toEqual(["button"]);
  expect(frame).not.toContain("Pinned in Home");
  expect(frame).toContain("Unmute A clear stock, start to finish");
  const restored = reduce(state, { type: "unfavorite", pin: state.pins[0]!.id });
  expect(rows(restored)).toEqual(rows(pinned));
  expect(activeTab(restored)?.pinned).toBe(true);
});

test("a tile activates and manages the same tab; closing keeps the Favorite", () => {
  const state = favorite(stubState(), "kombu");
  const pin = state.pins.at(-1)!.id;
  expect(rows(state)).not.toContain("kombu");
  const activated = reduce(state, { type: "openPin", pin });
  expect(activeTab(activated)?.id).toBe("kombu");
  expect(currentSpace(activated).tabs).toHaveLength(5);
  const menu = { type: "openPinMenu", pin, x: 4, y: 6 } as const;
  expect(reduce(activated, menu).overlay).toMatchObject({ kind: "tabMenu", tab: "kombu" });
  const closed = reduce(activated, { type: "close", tab: "kombu" });
  expect(reduce(closed, menu).overlay).toMatchObject({ kind: "pinMenu", pin });
  expect(closed.pins).toEqual(state.pins);
});

test("only the tab the tile opens disappears, even in folders and range selections", () => {
  const state = favorite(stubState(), "kombu");
  expect(reduce(state, { type: "selectTab", tab: "ume", how: "range" }).selected).toEqual(["stock", "ume"]);
  const folder = reduce(state, { type: "newFolder", tabs: ["kombu", "knife"] });
  expect(rows(folder)).not.toContain("kombu");
  expect(rows(folder)).toContain("knife");
  const space = currentSpace(folder);
  const tab = space.tabs.find((t) => t.id === "kombu")!;
  const copy = { ...tab, id: "copy" };
  const other = { ...tab, id: "other", url: tab.url + "/other" };
  expect(sidebarTabs({ ...space, tabs: [tab, copy, other] }, state.pins)).toEqual([copy, other]);
});

test("the active Favorite stays visible even with overflow and multiple speakers", () => {
  const pins = Array.from({ length: 7 }, (_, i) => ({ id: String(i) }));
  const fit = favoriteShelf(pins, new Set(pins.map((pin) => pin.id)), "6");
  expect(fit.rows.flat()).toContain(pins[6]!);
  expect(fit.overflow).not.toContain(pins[6]!);
  expect(fit.rows.flat().length + fit.overflow.length).toBe(7);
});
