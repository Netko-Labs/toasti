import { expect, test } from "bun:test";
import { MacShare } from "../src/bridge/mac-share.ts";

function receiver() {
  const requests: Buffer[] = [];
  const failures: boolean[] = [];
  const share = new MacShare((packet) => {
    if (packet) requests.push(packet);
  });
  share.producer(123);
  const start = () => share.start(1600, 1160, (retry) => failures.push(retry));
  const reply = (status: number, index = 0) => {
    const packet = Buffer.alloc(24);
    packet.writeUInt32LE(32, 0);
    packet.writeUInt32LE(status, 4);
    requests[index].copy(packet, 8, 20);
    return share.status(packet);
  };
  return { requests, failures, share, start, reply };
}

test("only the current receiver can enable page input or trigger a fallback", async () => {
  const { requests, failures, share, start, reply } = receiver();
  const pending = start();
  const first = requests[0];
  expect(first.length).toBe(36);
  expect([0, 4, 8, 12, 16].map((at) => first.readUInt32LE(at))).toEqual([32, 8, 123, 1600, 1160]);
  expect(share.status(Buffer.alloc(23))).toBe(false);
  expect(reply(4)).toBe(false);
  const sequence = ((BigInt(first.readUInt32LE(20)) | 0x80000000n) << 32n) | 1n;
  expect(share.presented(sequence)).toBe(false);
  expect(reply(1)).toBe(true);
  expect(await pending).toBe(first.subarray(20).toString("hex"));
  expect(share.presented(sequence)).toBe(true);
  expect(share.presented(1n)).toBe(false);
  const next = start();
  expect(share.presented(sequence)).toBe(false);
  expect(reply(0)).toBe(true);
  reply(1, 1);
  expect(await next).toBe(requests[1].subarray(20).toString("hex"));
  expect(failures).toEqual([]);
  reply(0, 1);
  expect(failures).toEqual([false]);
  expect(await start()).toBeUndefined();
  expect(requests).toHaveLength(2);
});

test("a legacy host disconnect disables sharing until the next producer", async () => {
  const { requests, share, start } = receiver();
  const pending = start();
  share.disconnected();
  expect(await pending).toBeUndefined();
  expect(await start()).toBeUndefined();
  expect(requests).toHaveLength(1);
  share.producer(456);
  const retry = start();
  expect(requests[1].readUInt32LE(8)).toBe(456);
  share.clear();
  expect(await retry).toBeUndefined();
});

test("a full frame cancels a pending viewport retry, even before first paint", async () => {
  const { failures, start, reply, share } = receiver();
  const pending = start();
  reply(1);
  await pending;
  reply(2);
  reply(3);
  await Bun.sleep(200);
  expect(failures).toEqual([]);
  reply(2);
  await Bun.sleep(200);
  expect(failures).toEqual([true]);
  share.clear();
});
