import { describe, expect, test } from "bun:test";
import { CdpClient, type CdpRequest } from "../src/agents/cdp.ts";
import { Pages } from "../src/bridge/windows/pages.ts";
import { decodeSurface, FrameLeases, type Release } from "../src/bridge/windows/frames.ts";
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
      const releases: Release[] = [];
      const pages = new Pages(cdp, () => {}, (_, done) => releases.push(done), false);
      const viewport = { width: 862, height: 664, deviceScaleFactor: 1.5 };
      pages.resize(viewport);
      await pages.start(false);
      const order = [
        "Browser.getWindowForTarget",
        "Browser.setContentsSize",
        "Emulation.setDeviceMetricsOverride",
        "Page.startScreencast",
      ];
      const sizes = calls.filter((call) => order.includes(call.method));
      expect(sizes.map((call) => call.method)).toEqual(order);
      expect(sizes[0]?.params).toEqual({ targetId: "target" });
      expect(sizes[1]?.params).toEqual({ windowId: 7, width: 862, height: 664 });
      expect(sizes[2]?.params).toMatchObject(viewport);
      expect(sizes[3]?.params).toEqual({ format: "toasti-native", maxWidth: 1293, maxHeight: 996 });
      expect(calls.some((call) => call.method === "Page.captureScreenshot")).toBe(false);

      const surface = Buffer.alloc(32);
      surface.write("TSF1");
      surface.writeUInt32LE(2, 4);
      surface.writeUInt32LE(1293, 16);
      surface.writeUInt32LE(996, 20);
      const send = (id: number, session = "tab") => cdp.receive(JSON.stringify({
        method: "Page.screencastFrame", params: { sessionId: id, data: surface.toString("base64") }, sessionId: session,
      }));
      const acks = () => calls.filter((c) => c.method === "Page.screencastFrameAck").map((c) => c.params?.sessionId);
      send(1, "inactive");
      send(2);
      send(3);
      expect(acks()).toEqual([1]);
      releases[0]!(true);
      await Bun.sleep(0);
      expect(acks()).toEqual([1, 2]);
      const streams = () => calls.filter((c) => c.method === "Page.startScreencast");
      expect(streams().at(-1)?.params?.format).toBe("toasti-bgra");
      releases[1]!(true);
      await Bun.sleep(0);
      expect(streams()).toHaveLength(2);
      pages.resize({ ...viewport, width: 420 });
      pages.resize({ ...viewport, width: 600 });
      await Bun.sleep(0);
      expect(streams()).toHaveLength(3);
      expect(streams().at(-1)?.params?.maxWidth).toBe(900);
      cdp.receive(JSON.stringify({ method: "Page.frameNavigated", params: { frame: {} }, sessionId: "tab" }));
      await Bun.sleep(0);
      send(4); // Old dimensions arrive after the document commits.
      await Bun.sleep(0);
      expect(releases).toHaveLength(2);
      expect(acks()).toContain(4);
      expect(calls.at(-1)?.method).toBe("Emulation.setDeviceMetricsOverride");
      expect(calls.at(-1)?.params?.width).toBe(600);
      expect(streams()).toHaveLength(3);
      pages.detach();
      await Bun.sleep(0);
      expect(calls.at(-1)?.method).toBe("Page.stopScreencast");
      pages.stop();
      cdp.close();
    });
  }
});

describe("native Windows surfaces", () => {
  const data = Buffer.alloc(32);
  data.write("TSF1");
  data.writeUInt32LE(1, 4);
  const bgra = data.toString("base64");
  data.writeUInt32LE(2, 4);
  const dxgi = data.toString("base64");

  test("acknowledgments follow actual leases, including out-of-order drops and disconnects", () => {
    const frames = new FrameLeases();
    const replies: (boolean | undefined)[] = [];
    const sent: Buffer[] = [];
    const input = new EmbedInput(() => {}, () => {}, (id, failed) => frames.release(id, failed));
    for (const descriptor of [dxgi, bgra]) frames.send(decodeSurface(descriptor)!, (failed) => replies.push(failed), (bytes) => sent.push(bytes));
    expect(sent.map((p) => [p.length, p.readUInt32LE(4)])).toEqual([[36, 2], [36, 1]]);
    expect(replies).toHaveLength(0);
    const response = packet(30, 12);
    response.writeUInt32LE(sent[1]!.readUInt32LE(32), 8);
    response.writeUInt32LE(1, 12);
    input.receive(response.subarray(0, 6));
    input.receive(Buffer.concat([response.subarray(6), response]));
    expect(replies).toEqual([true]);
    frames.close();
    frames.close();
    expect(replies).toEqual([true, undefined]);
  });

  test("a stalled host receives only the latest pending surface", () => {
    const frames = new FrameLeases();
    const sent: number[] = [];
    const returned: number[] = [];
    for (let id = 1; id <= 30; id++) {
      frames.send(decodeSurface(bgra)!, () => returned.push(id), () => sent.push(id));
    }
    expect(sent).toEqual([1, 2, 3, 4]);
    frames.release(3, false);
    expect(sent).toEqual([1, 2, 3, 4, 30]);
    frames.close();
    expect(new Set(returned).size).toBe(30);
    expect(returned).toHaveLength(30);
  });

  test("reject malformed, unknown or oversized descriptors before writing to a pipe", () => {
    const bad = Buffer.from(data);
    bad.writeUInt32LE(3, 4);
    for (const descriptor of ["invalid", "X".repeat(4096), Buffer.alloc(32).toString("base64"), bad.toString("base64")]) {
      expect(decodeSurface(descriptor)).toBeUndefined();
    }
  });
});
