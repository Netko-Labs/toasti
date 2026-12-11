/**
 * Now playing's room and timing (the design picks of 2026-12-11): the card folds before the tabs
 * keep less than three rows, the others scroll past two, and the pill waits for the sidebar to
 * have slid away and goes when it peeks out.
 */
import { expect, test } from "bun:test";
import { type NativeTransport, render } from "@mirinjs/metal";
import { useState } from "react";
import { cardFits, type NowPlayingModel, OTHERS_MAX, TABS_FLOOR, useNowPlaying } from "../src/shell/NowPlaying.tsx";
import { stubState } from "../src/state/stub.ts";

const quiet: NativeTransport = { send() {}, onEvent() {}, onClose() {}, simulate() {}, close() {} };
const wait = (ms: number) => new Promise((done) => setTimeout(done, ms));

test("the card fits while the tabs keep three rows, whether it is drawn or not (bounded-list)", () => {
  expect(TABS_FLOOR).toBe(3 * 36 + 2 * 4);
  expect(OTHERS_MAX).toBe(2 * 36 + 4);
  expect(cardFits(null, 80, false)).toBe(true);
  // Drawn as a row with 200 px of tabs: opening takes 80, leaving 120.
  expect(cardFits(200, 80, false)).toBe(true);
  expect(cardFits(180, 80, false)).toBe(false);
  // Drawn as the card with 120 px of tabs left: it stays, and it folds once the room drops under three rows.
  expect(cardFits(120, 80, true)).toBe(true);
  expect(cardFits(100, 80, true)).toBe(false);
});

test("the pill waits for the sidebar to slide away, and a peek puts it away (pill-after-slide)", async () => {
  let model: NowPlayingModel | null = null;
  let set: (next: { hidden: boolean; gone: boolean }) => void = () => {};
  const state = stubState(false);
  function Probe(): null {
    const [side, setSide] = useState({ hidden: true, gone: false });
    set = setSide;
    model = useNowPlaying(undefined, state, side.hidden, side.gone);
    return null;
  }
  const root = render(<Probe />, quiet);
  await wait(5);
  const pill = () => (model as NowPlayingModel | null)?.pill ?? null;
  expect((model as NowPlayingModel | null)?.sources.length ?? 0).toBeGreaterThan(0);
  // Hidden but still sliding away: queued.
  expect(pill()).toBeNull();
  set({ hidden: true, gone: true });
  await wait(5);
  expect(pill()).not.toBeNull();
  // A peek puts it away, and it doesn't come back with nothing new playing.
  set({ hidden: false, gone: false });
  await wait(5);
  expect(pill()).toBeNull();
  set({ hidden: true, gone: true });
  await wait(5);
  expect(pill()).toBeNull();
  root.unmount();
});
