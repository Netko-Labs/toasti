import { describe, expect, test } from "bun:test";
import { CdpClient, type CdpRequest } from "../src/agents/cdp.ts";
import { Pages } from "../src/bridge/windows/pages.ts";
import { EmbedInput } from "../src/bridge/windows/embed.ts";

function packet(type: number, length: number): Buffer {
  const p = Buffer.alloc(length + 4);
  p.writeUInt32LE(length);
  p.writeUInt32LE(type, 4);
  return p;
}

describe("Windows embed input", () => {
  test("split lengths and coalesced events keep the page's logical size and pointer coordinates", () => {
    const events: unknown[] = [];
    const input = new EmbedInput((viewport) => events.push(viewport), (method, params) => events.push({ method, ...params }));
    const size = packet(16, 16);
    size.writeUInt32LE(1335, 8);
    size.writeUInt32LE(885, 12);
    size.writeFloatLE(1.5, 16);
    const down = packet(18, 28);
    down.writeUInt32LE(1, 8);
    down.writeUInt32LE(1, 12);
    down.writeFloatLE(32.5, 16);
    down.writeFloatLE(58, 20);
    down.writeUInt32LE(3, 24);
    down.writeUInt32LE(1, 28);
    const up = Buffer.from(down);
    up.writeUInt32LE(2, 8);
    input.receive(size.subarray(0, 1));
    input.receive(size.subarray(1, 11));
    expect(events).toEqual([]);
    input.receive(Buffer.concat([size.subarray(11), down, up]));
    expect(events).toEqual([
      { width: 890, height: 590, deviceScaleFactor: 1.5 },
      { method: "Input.dispatchMouseEvent", type: "mousePressed", x: 32.5, y: 58, button: "left", buttons: 1, modifiers: 10, clickCount: 1 },
      { method: "Input.dispatchMouseEvent", type: "mouseReleased", x: 32.5, y: 58, button: "left", buttons: 0, modifiers: 10, clickCount: 1 },
    ]);
  });

  test("UTF-8 characters and key repeats type once each, control shortcuts send no text", () => {
    const events: Record<string, unknown>[] = [];
    const input = new EmbedInput(() => {}, (_, event) => events.push(event));
    const key = packet(22, 40);
    key.write("ñ", 20);
    for (const action of [0, 2, 1]) {
      key.writeUInt32LE(action, 8);
      input.receive(key);
    }
    const ctrl = packet(22, 40);
    ctrl.writeUInt32LE(2, 16);
    ctrl.write("a", 20);
    input.receive(ctrl);
    expect(events.map((e) => [e.type, e.text, e.autoRepeat])).toEqual([
      ["keyDown", "ñ", false], ["keyDown", "ñ", true], ["keyUp", "", false], ["rawKeyDown", "", false],
    ]);
    expect(events.at(-1)).toMatchObject({ modifiers: 2, windowsVirtualKeyCode: 65 });
  });

  test("rejects unbounded input before waiting for the payload", () => {
    const input = new EmbedInput(() => {}, () => {});
    expect(() => input.receive(Buffer.from([255, 255, 255, 255]))).toThrow("length");
  });
});

describe("Windows page size", () => {
  for (const refused of [false, true]) {
    test(refused ? "a fixed browser window still streams frames" : "the headless surface matches the viewport before the first frame", async () => {
      const calls: CdpRequest[] = [];
      const target = { type: "page", targetId: "target", title: "", url: "about:blank" };
      const replies: Record<string, unknown> = {
        "Target.getTargets": { targetInfos: [target] },
        "Target.attachToTarget": { sessionId: "tab" },
        "Browser.getWindowForTarget": { windowId: 7 },
        "Page.captureScreenshot": { data: "frame" },
        "Page.getNavigationHistory": { currentIndex: 0, entries: [] },
      };
      const cdp: CdpClient = new CdpClient((bytes) => {
        const call: CdpRequest = JSON.parse(new TextDecoder().decode(bytes.subarray(0, -1)));
        calls.push(call);
        const reply = refused && call.method === "Browser.setContentsSize"
          ? { error: { code: -32000, message: "Restore window to normal state" } }
          : { result: replies[call.method] ?? {} };
        cdp.receive(JSON.stringify({ id: call.id, ...reply }));
      });
      const pages = new Pages(cdp, () => {}, (_, done) => done(), false);
      const viewport = { width: 862, height: 664, deviceScaleFactor: 1.5 };
      pages.resize(viewport);
      await pages.start(false);
      const order = [
        "Browser.getWindowForTarget",
        "Browser.setContentsSize",
        "Emulation.setDeviceMetricsOverride",
        "Page.captureScreenshot",
        "Page.startScreencast",
      ];
      const sizes = calls.filter((call) => order.includes(call.method));
      expect(sizes.map((call) => call.method)).toEqual(order);
      expect(sizes[0]?.params).toEqual({ targetId: "target" });
      expect(sizes[1]?.params).toEqual({ windowId: 7, width: 862, height: 664 });
      expect(sizes[2]?.params).toMatchObject(viewport);
      pages.stop();
      cdp.close();
    });
  }
});
