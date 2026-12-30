import { expect, test } from "bun:test";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { startMacEngine } from "../src/bridge/mac-engine.ts";
import { connectPage } from "./native-page.ts";

const chrome = process.env.TOASTI_TEST_CHROMIUM;
const native = !["iosurface", "jpeg"].includes(process.env.TOASTI_MAC_TRANSPORT ?? "");

function scroll(dx: number, dy: number, phase: number, momentum = 0) {
  const frame = Buffer.alloc(28);
  frame.writeUInt32LE(24);
  frame.writeUInt32LE(19, 4);
  frame.writeFloatLE(200, 8);
  frame.writeFloatLE(200, 12);
  frame.writeFloatLE(dx, 16);
  frame.writeFloatLE(dy, 20);
  frame.writeUInt32LE(0x10 | (phase << 8) | (momentum << 16), 24);
  return frame;
}

test.skipIf(process.platform !== "darwin" || !native || !chrome)(
  "native Chromium keeps trackpad swipes on axis and allows deliberate diagonals",
  async () => {
    if (!chrome) throw new Error("Set TOASTI_TEST_CHROMIUM");
    const dir = mkdtempSync("/tmp/toasti-trackpad-");
    const file = join(dir, "scroll.html");
    writeFileSync(file, `<!doctype html><style>body{margin:0;width:6000px;height:6000px}</style>
      <script>
        onscroll = () => document.title = scrollX + ',' + scrollY;
        onload = () => scrollTo(500, 500);
      </script>`);
    const engine = startMacEngine({
      chrome, profile: join(dir, "profile"), url: pathToFileURL(file).href, extraFlags: ["--use-mock-keychain"],
    });
    let position = "";
    engine.onTabs((tabs) => { position = tabs.find((tab) => tab.active)?.title ?? ""; });
    async function at(expected: string) {
      const end = Date.now() + 5000;
      while (position !== expected && Date.now() < end) await Bun.sleep(20);
      expect(position).toBe(expected);
    }
    try {
      const peer = await connectPage(engine.pageSocket);
      try {
        await at("500,500");
        await peer.presented();
        peer.write(Buffer.concat([scroll(2, 16, 1), scroll(2, 16, 4), scroll(0, 0, 8),
          scroll(1, 8, 0, 1), scroll(1, 4, 0, 4), scroll(0, 0, 0, 8)]));
        await at("500,544");
        peer.write(Buffer.concat([scroll(-12, 1, 1), scroll(0, 0, 8)]));
        await at("488,544");
        peer.write(Buffer.concat([scroll(12, -12, 1), scroll(0, 0, 8)]));
        await at("500,532");
      } finally {
        peer.end();
      }
    } finally {
      await engine.stop();
      rmSync(dir, { recursive: true, force: true });
    }
  },
  30000,
);
