import { expect, test } from "bun:test";
import { parseLayer } from "../src/bridge/mac-layer.ts";
import { MacPopup } from "../src/bridge/mac-popup.ts";
import type { ExtensionPopup } from "../src/state/extensions.ts";
import { areaBeside, popupCorner } from "../src/state/extensions-page.ts";

const layer = { type: "popup" as const, tab: 7, extension: "abc", context: 12, width: 480, height: 360, scale: 2 };

test("a popup's layer names its extension, and is checked as a page's is", () => {
  expect(parseLayer(JSON.stringify(layer))).toEqual(layer);
  expect(parseLayer('{"type":"popupClosed","tab":7}')).toEqual({ type: "popupClosed", tab: 7 });
  for (const patch of [{ extension: 5 }, { context: 0 }, { width: 0 }, { tab: 0 }]) expect(parseLayer(JSON.stringify({ ...layer, ...patch }))).toBeNull();
});

test("its layer goes to the embed that comes after it, and again as its page grows", () => {
  const drawn: number[] = [];
  let cleared = 0;
  const heard: (ExtensionPopup | null)[] = [];
  const surface = { layer: ({ height }: { height: number }) => { drawn.push(height); }, clear: () => { cleared++; }, visible: () => drawn.length > 0 };
  const popup = new MacPopup(surface, (open) => heard.push(open));
  popup.show(layer);
  expect(drawn).toEqual([]);
  expect(popup.tab()).toBeUndefined();
  popup.embed({ width: 240, height: 180, scale: 2 });
  popup.embed({ width: 240, height: 180, scale: 2 });
  expect(drawn).toEqual([360]);
  expect(popup.tab()).toBe(7);
  popup.show({ ...layer, height: 400 });
  expect(drawn).toEqual([360, 400]);
  popup.closed();
  popup.closed();
  expect(cleared).toBe(1);
  expect(popup.tab()).toBeUndefined();
  expect(heard).toEqual([
    { extension: "abc", tab: 7, width: 240, height: 180 },
    { extension: "abc", tab: 7, width: 240, height: 200 },
    null,
  ]);
});

test("it opens beside its button, in the page's corner without one, and stays inside a small page", () => {
  const area = { x: 260, y: 10, width: 900, height: 700 };
  expect(popupCorner(area, { width: 300, height: 200 }, "left")).toEqual({ left: 268, top: 18 });
  expect(popupCorner(area, { width: 300, height: 200 }, "right")).toEqual({ left: 852, top: 18 });
  expect(popupCorner({ ...area, width: 300, height: 204 }, { width: 300, height: 200 }, "left")).toEqual({ left: 260, top: 12 });
  expect(popupCorner(area, { width: 300, height: 200 }, "left", 96)).toEqual({ left: 268, top: 96 });
  expect(popupCorner(area, { width: 300, height: 600 }, "right", 200)).toEqual({ left: 852, top: 102 });
  expect(popupCorner({ ...area, height: 160 }, { width: 300, height: 200 }, "left", 96).top).toBe(10);
});

test("a peeking sidebar covers the page's edge, so it opens past the sidebar", () => {
  const area = { x: 8, y: 8, width: 984, height: 700 };
  expect(areaBeside(area, "left", 266, 1000)).toEqual({ x: 266, y: 8, width: 726, height: 700 });
  expect(areaBeside(area, "right", 266, 1000)).toEqual({ x: 8, y: 8, width: 726, height: 700 });
});
