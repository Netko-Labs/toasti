import { expect, test } from "bun:test";
import { parseLayer } from "../src/bridge/mac-native.ts";

const layer = { type: "layer" as const, tab: 7, context: 0xffffffff, width: 2044, height: 1608, scale: 2 };

test("native descriptors carry an unsigned Core Animation context, never pixel data", () => {
  expect(parseLayer(JSON.stringify(layer))).toEqual(layer);
  expect(parseLayer('{"type":"clear","tab":0}')).toEqual({ type: "clear", tab: 0 });
  for (const patch of [
    { type: "frame" }, { tab: 0 }, { tab: -1 }, { tab: "7" },
    { context: 0 }, { context: 1.5 }, { context: 0x100000000 },
    { height: 0 }, { width: 16385 }, { width: 16384, height: 8192 }, { scale: 0 },
  ]) expect(parseLayer(JSON.stringify({ ...layer, ...patch }))).toBeNull();
  expect(parseLayer("broken")).toBeNull();
});
