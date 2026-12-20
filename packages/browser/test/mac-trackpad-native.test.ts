import { expect, test } from "bun:test";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { startMacEngine } from "../src/bridge/mac-engine.ts";

const chrome = process.env.TOASTI_TEST_CHROMIUM;
const native = !["iosurface", "jpeg"].includes(process.env.TOASTI_MAC_TRANSPORT ?? "");

// Exercise the native page through Mirin's socket without moving the user's pointer.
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
      let incoming = Buffer.alloc(0);
      let presented = false;
      const peer = await Bun.connect({
        unix: engine.pageSocket,
        socket: {
          data(socket, bytes) {
            incoming = Buffer.concat([incoming, bytes]);
            while (incoming.length >= 4 && incoming.length >= 4 + incoming.readUInt32LE()) {
              const length = incoming.readUInt32LE();
              // Input stays gated until Mirin acknowledges the active remote layer.
              if (length === 24 && incoming.readUInt32LE(4) === 9) {
                const ack = Buffer.alloc(28);
                ack.writeUInt32LE(24);
                ack.writeUInt32LE(21, 4);
                ack.writeBigUInt64LE(incoming.readBigUInt64LE(20), 8);
                socket.write(ack);
                presented = true;
              }
              incoming = incoming.subarray(4 + length);
            }
          },
        },
      });
      try {
        const size = Buffer.alloc(20);
        size.writeUInt32LE(16);
        size.writeUInt32LE(16, 4);
        size.writeUInt32LE(1600, 8);
        size.writeUInt32LE(1200, 12);
        size.writeFloatLE(2, 16);
        peer.write(size);
        await at("500,500");
        const deadline = Date.now() + 5000;
        while (!presented && Date.now() < deadline) await Bun.sleep(20);
        expect(presented).toBe(true);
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
