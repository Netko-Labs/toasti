/**
 * A circle stays a circle: a view with a fixed width and height in a flex row or column shrinks
 * like CSS's (mirin's `flexShrink` is 1 unless it says 0), so a dot beside a title too long for
 * its row was squeezed into an oval (an 8 × 8 dot laid out 2 × 8). Every fixed-size round view
 * says `flexShrink: 0`.
 */
import { expect, test } from "bun:test";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { type NativeTransport, render } from "@mirinjs/metal";
import { detectPlatform } from "../src/platform.ts";
import { Shell } from "../src/shell/Shell.tsx";

type Node = { type: string; props?: Record<string, unknown>; children?: unknown[] };

/** Round, fixed-size views a flex parent may still squeeze. */
function squeezable(node: unknown, out: string[]): void {
  if (!node || typeof node !== "object") return;
  const { type, props = {}, children = [] } = node as Node;
  if (type === "view") {
    const { width, height, cornerRadius, shrink, absolute } = props as Record<string, number | boolean | undefined>;
    if (
      typeof width === "number" &&
      width === height &&
      typeof cornerRadius === "number" &&
      cornerRadius * 2 >= width &&
      absolute !== true &&
      shrink !== false
    ) {
      out.push(`${width}×${height} r=${cornerRadius} (view ${String(props.id)})`);
    }
  }
  for (const child of children) squeezable(child, out);
}

async function tree(firstRun: boolean): Promise<unknown> {
  let last = "";
  const transport: NativeTransport = {
    send(line) {
      if (line.startsWith('{"type"')) last = line;
    },
    onEvent() {},
    onClose() {},
    simulate() {},
    close() {},
  };
  const root = render(<Shell platform={detectPlatform()} theme="light" firstRun={firstRun} />, transport);
  await new Promise((done) => setTimeout(done, 50));
  root.unmount();
  return JSON.parse(last);
}

test("the shell's round views keep their size (no squeezed circles)", async () => {
  for (const firstRun of [false, true]) {
    const found: string[] = [];
    squeezable(await tree(firstRun), found);
    expect(found).toEqual([]);
  }
});

test("every fixed-size round or tile view in the shell's source says flexShrink: 0", () => {
  const dir = join(import.meta.dir, "../src/shell");
  const found: string[] = [];
  for (const file of readdirSync(dir).filter((name) => name.endsWith(".tsx"))) {
    const source = readFileSync(join(dir, file), "utf8");
    for (const match of source.matchAll(/style=\{\{([\s\S]*?)\}\}/g)) {
      const style = match[1] ?? "";
      const width = /\bwidth:\s*([^,}\n]+)/.exec(style)?.[1]?.trim();
      const height = /\bheight:\s*([^,}\n]+)/.exec(style)?.[1]?.trim();
      if (!width || width !== height || !style.includes("borderRadius") || style.includes('"absolute"')) continue;
      // An <Image> takes no flexShrink: its fixed-size wrapper is the flex item, and says it.
      if (source.slice(source.lastIndexOf("<", match.index), match.index).startsWith("<Image")) continue;
      if (!/flexShrink:\s*0/.test(style)) {
        found.push(`${file}:${source.slice(0, match.index).split("\n").length} (${width} × ${height})`);
      }
    }
  }
  expect(found).toEqual([]);
});
