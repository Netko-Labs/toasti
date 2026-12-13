import { expect, test } from "bun:test";
import { MacStream } from "../src/bridge/mac-stream.ts";

// Just the JPEG prefix Chromium sends, with an application segment before SOF.
function header(width: number, height: number) {
  const bytes = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 4, 0, 0, 0xff, 0xc0, 0, 8, 8, 0, 0, 0, 0, 0]);
  bytes.writeUInt16BE(height, 13);
  bytes.writeUInt16BE(width, 15);
  return bytes.toString("base64");
}

test("a new screencast acknowledges a stale JPEG without stretching it across the page", async () => {
  const painted: string[] = [];
  const acks: unknown[] = [];
  const stream = new MacStream(
    { async send(method, params) {
      if (method === "Page.screencastFrameAck") acks.push(params?.sessionId);
    } },
    { clear() {}, discard() {}, frame(data, ack) { painted.push(data); ack(); } },
    () => {},
    (error) => { throw error; },
  );
  try {
    stream.resize({ width: 1022, height: 804, scale: 2 });
    const metadata = { deviceWidth: 1022, deviceHeight: 804 };
    await stream.activate("page");
    stream.frame("page", { sessionId: 1, metadata, data: header(2044, 691) });
    expect(painted).toHaveLength(0);
    expect(acks).toEqual([1]);
    stream.frame("page", { sessionId: 2, metadata, data: header(2044, 1608) });
    await stream.activate("second");
    stream.frame("second", { sessionId: 3, metadata, data: header(1022, 803) });
    expect(painted).toEqual([header(2044, 1608), header(1022, 803)]);
    expect(acks).toEqual([1, 2, 3]);
  } finally {
    stream.dispose();
  }
});
