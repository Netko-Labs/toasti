/**
 * Fullscreen and locks, as the bridge tells them (`exclusiveAccess`): the
 * shell gives a fullscreen page the whole window, and says how to leave,
 * in place of Chrome's own bubble (docs/bridge.md, "Fullscreen").
 */
import type { ExclusiveAccess, ExclusiveKind } from "../bridge/protocol.ts";

/** How long the hint stays over the page after fullscreen or a lock begins. */
export const HINT_MS = 4000;

export const NO_ACCESS: ExclusiveAccess = { type: "exclusiveAccess", kind: "none", origin: "" };

/** Whether the page has the whole window: the sidebar and gutters go away. */
export function fillsWindow(kind: ExclusiveKind): boolean {
  return kind !== "none" && kind !== "pointerLock";
}

/** The hint's words: who has the window, and how to leave; null for none. */
export function leaveHint(access: ExclusiveAccess): string | null {
  const how = {
    none: null,
    fullscreen: "Press Esc to exit full screen",
    fullscreenPointerLock: "Press Esc to exit full screen",
    keyboardLock: "Press and hold Esc to exit full screen",
    pointerLock: "Press Esc to show your pointer",
    browserFullscreen: "Press F11 to exit full screen",
  }[access.kind];
  if (!how) return null;
  const host = hostOf(access.origin);
  return host ? `${host} · ${how}` : how;
}

function hostOf(origin: string): string {
  try {
    return origin ? new URL(origin).host : "";
  } catch {
    return "";
  }
}
