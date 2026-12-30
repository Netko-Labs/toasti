import { expect, test } from "bun:test";
import { join } from "node:path";
import { parseLayer } from "../src/bridge/mac-layer.ts";
import { NativePages, pipeLines } from "../src/bridge/mac-native.ts";
import { MacPopup } from "../src/bridge/mac-popup.ts";
import type { LibraryMessage } from "../src/bridge/protocol.ts";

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

const PIPE_LINE = 1024 * 1024;

test("a message longer than the pipe's line goes in pieces, never through a character", () => {
  expect(pipeLines('{"type":"quit"}')).toEqual(['{"type":"quit"}']);
  // An emoji sits across every place a piece could end.
  const json = JSON.stringify({ title: `x${"🍞".repeat(600000)}` });
  const lines = pipeLines(json);
  expect(lines.length).toBeGreaterThan(1);
  for (const line of lines) expect(Buffer.byteLength(line)).toBeLessThan(PIPE_LINE);
  expect(lines.map((line) => line[0]).join("")).toMatch(/^\++-$/);
  // Each is whole UTF-8 of its own.
  expect(lines.map((line) => Buffer.from(line).toString().slice(1)).join("")).toBe(json);
});

test("a Chromium slow to read still gets a long message whole, and its long answer is read", async () => {
  const child = Bun.spawn([process.execPath, join(import.meta.dir, "fixtures/slow-chromium.ts")], { stdio: ["ignore", "ignore", "inherit", "pipe", "pipe"] });
  const [, , , write, read] = child.stdio;
  if (write == null || read == null) throw new Error("Expected both pipes");
  const surface = { producer() {}, clear() {}, layer() {}, visible: () => false, frame() {}, close() {} };
  const heard: LibraryMessage[] = [];
  let failures = 0;
  const pages = new NativePages({ write, read }, surface as never, new MacPopup(surface, () => {}), () => {}, () => {}, (message) => heard.push(message), false, () => { failures++; });
  await pages.start("about:blank");
  const entries = Array.from({ length: 30000 }, (_, i) => ({ url: `https://a.example/${i}`, title: `Títle ${i} ${"y".repeat(60)}`, visits: 1, typed: 0, last: i, time: i }));
  expect(pages.command({ type: "historyImport", from: "helium", entries })).toBe(true);
  pages.command({ type: "quit" });
  await child.exited;
  while (heard.length === 0 && failures === 0) await Bun.sleep(5);
  pages.dispose();
  const [answer] = heard;
  if (answer?.type !== "historyResults") throw new Error("Expected the entries back");
  expect(answer.entries.map((entry) => entry.title)).toEqual(entries.map((entry) => entry.title));
  expect(answer.request).toBeLessThan(PIPE_LINE);
  expect(failures).toBe(0);
}, 8000);
