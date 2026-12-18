/**
 * Telling a Dashi TV what the remote's touch surface is for while Toasti is in front
 * (docs/decisions.md, "Toasti on a TV"): `steps` on Toasti's own screens, where a swipe moves the
 * ring, and `pointer` on a web page. Dashi's TV shell decides it by the app in front today, so it
 * needs a word from the app: a line on a socket of the shell's in the session's run folder,
 * `{"app":"dev.netko.toasti","touch":"pointer"}`, which holds for as long as the connection does
 * (the shape Dashi's own `/run/dashi-remote/touch.sock` has). Dashi does not serve this socket
 * yet: until it does nothing answers, and Toasti asks again now and then. Off Dashi there is no
 * socket to find, and nothing is asked.
 */
import { join } from "node:path";
import type { TouchUse } from "../state/tv.ts";

/** The socket's name in `$XDG_RUNTIME_DIR`. */
export const TV_TOUCH_SOCKET = "dashi-tv.sock";
/** The wait before asking again: Dashi's shell may start later, or reload. */
export const TV_TOUCH_RETRY_MS = 5000;

export const tvTouchPath = (env: Readonly<Record<string, string | undefined>> = process.env): string | null =>
  env.XDG_RUNTIME_DIR ? join(env.XDG_RUNTIME_DIR, TV_TOUCH_SOCKET) : null;

/** The line that says it. */
export const tvTouchLine = (app: string, touch: TouchUse): string => `${JSON.stringify({ app, touch })}\n`;

/** A connection to say lines on. */
export interface TouchLine {
  say: (line: string) => void;
  hangUp: () => void;
}
/** Makes one; `closed` is called once it ends or can't be made. */
export type TouchDial = (path: string, closed: () => void) => TouchLine | null | Promise<TouchLine | null>;

const dial: TouchDial = async (path, closed) => {
  try {
    const socket = await Bun.connect({ unix: path, socket: { data() {}, close: closed, error() {} } });
    return { say: (line) => void socket.write(line), hangUp: () => socket.end() };
  } catch {
    closed();
    return null;
  }
};

export interface TvTouch {
  /** What touch is for from now on; said at once when connected, and again on each new connection. */
  ask(use: TouchUse): void;
  close(): void;
}

/** Says `use` on the socket at `path`, connecting again after `TV_TOUCH_RETRY_MS` whenever it ends. */
export function startTvTouch(
  app: string,
  path: string | null = tvTouchPath(),
  connect: TouchDial = dial,
  timers: { set: typeof setTimeout; clear: typeof clearTimeout } = { set: setTimeout, clear: clearTimeout },
): TvTouch {
  let use: TouchUse = "steps";
  let line: TouchLine | null = null;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let closed = false;
  const again = (): void => {
    line = null;
    if (!closed && timer === null) timer = timers.set(open, TV_TOUCH_RETRY_MS);
  };
  function open(): void {
    timer = null;
    if (closed || path === null) return;
    void Promise.resolve(connect(path, again)).then((made) => {
      if (!made) return;
      if (closed) return made.hangUp();
      line = made;
      made.say(tvTouchLine(app, use));
    });
  }
  open();
  return {
    ask(next) {
      if (next === use) return;
      use = next;
      line?.say(tvTouchLine(app, use));
    },
    close() {
      closed = true;
      if (timer !== null) timers.clear(timer);
      line?.hangUp();
    },
  };
}
