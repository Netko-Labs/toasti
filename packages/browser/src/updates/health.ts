/** Whether this copy works: the version before it is kept until it does (docs/updates.md). */
import type { Engine } from "../bridge/engine.ts";

export interface Health {
  /** Pages load. */
  isWorking: () => boolean;
  /** Chromium crashed and hasn't come back. */
  hasLostPages: () => boolean;
}

export function watchHealth(engine: Pick<Engine, "onHello" | "onExit"> | undefined): Health {
  let pages: "starting" | "working" | "lost" = engine ? "starting" : "working";
  engine?.onHello(() => {
    pages = "working";
  });
  engine?.onExit((code) => {
    if (code !== 0) pages = "lost";
  });
  return { isWorking: () => pages === "working", hasLostPages: () => pages === "lost" };
}
