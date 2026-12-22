/**
 * Keeps this copy current: asks the channel, downloads quietly, then waits
 * for the person to restart. The checks and the swap are Metal's
 * (`checkForUpdate`, mirin's docs/metal/desktop.md).
 */
import type { UpdateCandidate } from "@mirinjs/metal";

export type UpdateStatus =
  | { kind: "current"; checkedAt: number | null }
  | { kind: "checking" }
  /** `share`: how much of it arrived, 0 to 1. */
  | { kind: "downloading"; share: number }
  | { kind: "ready"; release: number }
  | { kind: "installing"; release: number }
  /** This release crashed after its restart, and Metal went back to this copy. */
  | { kind: "undone"; release: number }
  | { kind: "failed"; what: "check" | "install" };

export interface Updater {
  status: () => UpdateStatus;
  subscribe: (listener: () => void) => () => void;
  check: () => Promise<void>;
  /** Checks, and takes a release that was undone here too. */
  retry: () => Promise<void>;
  /** Installs the downloaded release and starts it in this one's place. */
  install: () => Promise<void>;
  /** Checks a moment after the start, then every few hours. */
  start: () => () => void;
}

export interface UpdaterParts {
  /** The channel's release, if it is newer than this copy. */
  find: () => Promise<UpdateCandidate | null>;
  /** Removes the version the last update replaced, once this one works. */
  settle: () => Promise<unknown>;
  /** Closes everything; the process still runs after it. */
  quit: () => Promise<boolean>;
  now?: () => number;
  log?: (message: string) => void;
}

export const FIRST_CHECK_MS = 30_000;
export const CHECK_EVERY_MS = 4 * 60 * 60_000;

export function createUpdater({ find, settle, quit, now = Date.now, log = console.error }: UpdaterParts): Updater {
  const listeners = new Set<() => void>();
  let status: UpdateStatus = { kind: "current", checkedAt: null };
  let ready: UpdateCandidate | null = null;
  let checking: Promise<void> | null = null;
  const set = (next: UpdateStatus): void => {
    status = next;
    for (const listener of listeners) listener();
  };
  const fail = (what: "check" | "install", error: unknown): void => {
    log(`toasti: update ${what} failed: ${error instanceof Error ? error.message : error}`);
    set({ kind: "failed", what });
  };

  async function look(takesUndone: boolean): Promise<void> {
    // A release that waits for its restart keeps its place while a newer one is looked for.
    const waiting = ready;
    if (!waiting) set({ kind: "checking" });
    try {
      await settle();
      const found = await find();
      if (!found || (waiting && found.release <= waiting.release)) {
        if (!waiting) set({ kind: "current", checkedAt: now() });
        return;
      }
      if (found.hasFailed && !takesUndone) {
        if (!waiting) set({ kind: "undone", release: found.release });
        return;
      }
      if (!waiting) set({ kind: "downloading", share: 0 });
      let shown = 0;
      await found.stage(({ received, total }) => {
        const share = total === 0 ? 1 : received / total;
        if (waiting || share - shown < 0.01) return;
        shown = share;
        set({ kind: "downloading", share });
      });
      ready = found;
      // The person may have restarted into the waiting one meanwhile.
      if (status.kind !== "installing") set({ kind: "ready", release: found.release });
    } catch (error) {
      if (waiting) log(`toasti: update check failed: ${error instanceof Error ? error.message : error}`);
      else fail("check", error);
    }
  }

  const check = (takesUndone = false): Promise<void> => {
    if (status.kind === "installing") return Promise.resolve();
    checking ??= look(takesUndone).finally(() => {
      checking = null;
    });
    return checking;
  };

  return {
    status: () => status,
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    check: () => check(),
    retry: () => check(true),
    async install() {
      const candidate = ready;
      if (!candidate?.installAndRestart || status.kind === "installing") return;
      set({ kind: "installing", release: candidate.release });
      try {
        await candidate.installAndRestart(quit);
        set({ kind: "ready", release: candidate.release });
      } catch (error) {
        ready = null;
        fail("install", error);
      }
    },
    start() {
      let every: ReturnType<typeof setInterval> | undefined;
      const first = setTimeout(() => {
        void check();
        every = setInterval(() => void check(), CHECK_EVERY_MS);
      }, FIRST_CHECK_MS);
      return () => {
        clearTimeout(first);
        clearInterval(every);
      };
    },
  };
}
