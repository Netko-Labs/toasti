import { expect, test } from "bun:test";
import { startTvTouch, TV_TOUCH_RETRY_MS, tvTouchLine, tvTouchPath } from "../src/bridge/tv-touch.ts";

/** Timers a test runs by hand. */
function timers(): { set: typeof setTimeout; clear: typeof clearTimeout; due: { run: () => void; ms: number }[] } {
  const due: { run: () => void; ms: number }[] = [];
  const set = ((run: () => void, ms: number) => {
    due.push({ run, ms });
    return due.length;
  }) as unknown as typeof setTimeout;
  const clear = (() => {
    due.length = 0;
  }) as unknown as typeof clearTimeout;
  return { set, clear, due };
}

test("the socket is in the session's run folder, and off a session there is none", () => {
  expect(tvTouchPath({ XDG_RUNTIME_DIR: "/run/user/1000" })).toBe("/run/user/1000/dashi-tv.sock");
  expect(tvTouchPath({})).toBeNull();
  expect(tvTouchLine("dev.netko.toasti", "pointer")).toBe('{"app":"dev.netko.toasti","touch":"pointer"}\n');
});

test("says what touch is for on connecting and on each change, once", async () => {
  const said: string[] = [];
  const clock = timers();
  const touch = startTvTouch("dev.netko.toasti", "/run/x/dashi-tv.sock", () => ({ say: (line) => void said.push(line), hangUp: () => void said.push("bye") }), clock);
  await Promise.resolve();
  touch.ask("pointer");
  touch.ask("pointer");
  touch.ask("steps");
  expect(said).toEqual([tvTouchLine("dev.netko.toasti", "steps"), tvTouchLine("dev.netko.toasti", "pointer"), tvTouchLine("dev.netko.toasti", "steps")]);
  touch.close();
  expect(said.at(-1)).toBe("bye");
});

test("asks again later when nothing answers, and says the latest then", async () => {
  const said: string[] = [];
  const clock = timers();
  let served = false;
  const touch = startTvTouch(
    "dev.netko.toasti",
    "/run/x/dashi-tv.sock",
    (_path, closed) => {
      if (served) return { say: (line) => void said.push(line), hangUp: () => {} };
      closed();
      return null;
    },
    clock,
  );
  await Promise.resolve();
  touch.ask("pointer");
  expect(said).toEqual([]);
  expect(clock.due.map((each) => each.ms)).toEqual([TV_TOUCH_RETRY_MS]);
  served = true;
  clock.due.shift()?.run();
  await Promise.resolve();
  expect(said).toEqual([tvTouchLine("dev.netko.toasti", "pointer")]);
  touch.close();
});

test("with no socket to find, nothing is asked", async () => {
  let dialled = 0;
  const touch = startTvTouch("dev.netko.toasti", null, () => {
    dialled += 1;
    return null;
  }, timers());
  await Promise.resolve();
  touch.ask("pointer");
  expect(dialled).toBe(0);
  touch.close();
});
