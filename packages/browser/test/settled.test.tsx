/**
 * The lights wait for the sidebar to stop moving (`useSettled`), and a
 * sidebar that turns round mid-slide is still moving.
 */
import { expect, test } from "bun:test";
import { render, type NativeTransport } from "@mirinjs/metal";
import { useState } from "react";
import { useSettled } from "../src/shell/window-lights.ts";

const quiet: NativeTransport = { send() {}, onEvent() {}, onClose() {}, simulate() {}, close() {} };
const wait = (ms: number) => new Promise((done) => setTimeout(done, ms));
const MS = 40;

test("a key that comes back before the wait is over waits again", async () => {
  const seen: boolean[] = [];
  let turn: (key: string) => void = () => {};
  function Probe(): null {
    const [key, setKey] = useState("out");
    turn = setKey;
    seen.push(useSettled(key, MS));
    return null;
  }
  const root = render(<Probe />, quiet);
  await wait(5);
  expect(seen.at(-1)).toBe(true);
  turn("away");
  await wait(5);
  expect(seen.at(-1)).toBe(false);
  // Back before the slide is over: still moving.
  turn("out");
  await wait(5);
  expect(seen.at(-1)).toBe(false);
  await wait(MS * 2);
  expect(seen.at(-1)).toBe(true);
  root.unmount();
});
