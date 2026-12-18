/**
 * Whether Toasti runs as a television's browser (docs/decisions.md, "Toasti on a TV"): the layout a
 * remote works (`state/tv.ts`, `shell/tv/`). On a Dashi TV, which says so with a file as it does to
 * its own apps (Dashi's `isTelevision`: `DASHI_TV=1` or `0` for a checkout, else the dashi-tv
 * package's file), or with `--tv`; `--no-tv` keeps the desktop's window there. Found at run time:
 * nothing of Dashi's is imported, and off a TV nothing changes.
 */
import { existsSync } from "node:fs";

/** The file Dashi's TV package ships (dashiOS, `src/shared/machine/television.ts`). */
export const DASHI_TV_FILE = "/usr/share/dashi/tv";

type Env = Readonly<Record<string, string | undefined>>;

/** This computer is a Dashi TV. */
export function isDashiTv(env: Env = process.env, exists: (path: string) => boolean = existsSync): boolean {
  const { DASHI_TV } = env;
  return DASHI_TV === "1" || (DASHI_TV !== "0" && exists(DASHI_TV_FILE));
}

/** The TV layout is on: `--tv` or a Dashi TV, unless `--no-tv`; the flag said last wins. */
export function tvMode(args: readonly string[], env: Env = process.env, exists: (path: string) => boolean = existsSync): boolean {
  const said = args.filter((arg) => arg === "--tv" || arg === "--no-tv").at(-1);
  if (said !== undefined) return said === "--tv";
  return isDashiTv(env, exists);
}
