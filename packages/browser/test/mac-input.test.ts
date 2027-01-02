import { expect, test } from "bun:test";
import { MacInput } from "../src/bridge/mac-input.ts";

function receiver() {
  const messages: unknown[] = [];
  const input = new MacInput(
    (size) => messages.push(size),
    (method, params) => messages.push({ method, ...params }),
    (sequence) => messages.push(sequence),
  );
  return { messages, input };
}

function packet(kind: number, size: number) {
  const bytes = Buffer.alloc(size);
  bytes.writeUInt32LE(kind);
  return bytes;
}

test("Retina configuration, scroll and held mouse buttons retain logical coordinates", () => {
  const { messages, input } = receiver();
  const size = packet(16, 16);
  size.writeUInt32LE(2044, 4);
  size.writeUInt32LE(1608, 8);
  size.writeFloatLE(2, 12);
  expect(input.receive(size)).toBe(true);
  expect(messages.shift()).toEqual({ width: 1022, height: 804, scale: 2 });
  const pointer = packet(18, 28);
  pointer.writeUInt32LE(1, 4);
  pointer.writeUInt32LE(1, 8);
  pointer.writeFloatLE(18.5, 12);
  pointer.writeFloatLE(30, 16);
  pointer.writeUInt32LE(9, 20);
  pointer.writeUInt32LE(2, 24);
  input.receive(pointer);
  expect(messages.shift()).toMatchObject({
    method: "Input.dispatchMouseEvent", type: "mousePressed", button: "left",
    buttons: 1, x: 18.5, y: 30, modifiers: 12, clickCount: 2,
  });
  pointer.writeUInt32LE(2, 4);
  input.receive(pointer);
  expect(messages.shift()).toMatchObject({ type: "mouseReleased", buttons: 0 });
  const wheel = packet(19, 24);
  wheel.writeFloatLE(23.25, 4);
  wheel.writeFloatLE(9, 8);
  wheel.writeFloatLE(-12.5, 12);
  wheel.writeFloatLE(41, 16);
  input.receive(wheel);
  expect(messages.shift()).toEqual({
    method: "Input.dispatchMouseEvent", type: "mouseWheel", x: 23.25, y: 9, deltaX: -12.5, deltaY: 41, modifiers: 0,
  });
});

test("trackpad contact, momentum and zero-distance endings reach Chromium in logical pixels", () => {
  const { messages, input } = receiver();
  const wheel = packet(19, 24);
  for (const [phase, momentumPhase, dx, dy] of [
    [1, 0, 0.5, 16], [4, 0, 2, -12], [8, 0, 0, 0],
    [0, 1, -4, 0], [0, 4, -1, 0], [0, 8, 0, 0], [0, 0, 0, 2],
  ]) {
    wheel.writeFloatLE(dx, 12);
    wheel.writeFloatLE(dy, 16);
    wheel.writeUInt32LE(0x19 | (phase << 8) | (momentumPhase << 16), 20);
    expect(input.receive(wheel)).toBe(true);
    expect(messages.shift()).toMatchObject({
      type: "mouseWheel", deltaX: dx, deltaY: dy, modifiers: 12, precise: true, phase, momentumPhase,
    });
  }
});

test("scroll rejects reserved bits and phases on a discrete wheel", () => {
  const { messages, input } = receiver();
  const wheel = packet(19, 24);
  for (const bits of [0x20, 0x100, 0x40000, 0x4010, 0x400010, 0x80000010]) {
    wheel.writeUInt32LE(bits, 20);
    expect(input.receive(wheel)).toBe(false);
  }
  expect(messages).toEqual([]);
});

test("UTF-8, shortcuts, composition and presentation acknowledgments", () => {
  const { messages, input } = receiver();
  const key = packet(22, 40);
  key.write("é", 16);
  input.receive(key);
  expect(messages.shift()).toMatchObject({ type: "keyDown", text: "é" });
  key.writeUInt32LE(8, 12);
  key.write("a\0", 16);
  input.receive(key);
  expect(messages.shift()).toMatchObject({ modifiers: 4, key: "a", text: "", commands: ["selectAll"] });
  const compose = packet(24, 56);
  compose.writeUInt32LE(1, 4);
  compose.write("あ", 8);
  input.receive(compose);
  expect(messages.shift()).toMatchObject({ method: "Input.imeSetComposition", selectionEnd: 1, text: "あ" });
  const presented = packet(21, 24);
  presented.writeBigUInt64LE(2n ** 60n + 1n, 4);
  input.receive(presented);
  expect(messages.shift()).toBe(2n ** 60n + 1n);
});

test("invalid host packets never reach Chromium", () => {
  const { messages, input } = receiver();
  const mouse = packet(18, 28);
  mouse.writeFloatLE(NaN, 12);
  for (const bytes of [Buffer.alloc(1), packet(16, 16), packet(123, 4), packet(22, 39), packet(19, 40), mouse]) {
    expect(input.receive(bytes)).toBe(false);
  }
  expect(messages).toHaveLength(0);
});

test("the page's place on the desktop is whole pixels, on a display left of the first too", () => {
  const { messages, input } = receiver();
  const place = packet(28, 12);
  place.writeFloatLE(-1500.5, 4);
  place.writeFloatLE(72.4, 8);
  expect(input.receive(place)).toBe(true);
  expect(messages).toEqual([{ method: "Toasti.place", x: -1500, y: 72 }]);
  place.writeFloatLE(Number.NaN, 4);
  expect(input.receive(place)).toBe(false);
  expect(input.receive(packet(28, 8))).toBe(false);
});
