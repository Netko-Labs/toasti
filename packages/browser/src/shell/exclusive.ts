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

/**
 * Where fullscreen began, as the shell sees it: the shown tab, or, when the shell shows one of its
 * own pages, any of Chrome's. Chrome's active tab is behind that page, and an agent's click there
 * can still make it fullscreen; leaving works from any tab of the window.
 */
export function fullscreenStart(shown: number | null, chromeTabs: readonly number[]): number | null {
  return shown ?? chromeTabs[0] ?? null;
}

/**
 * The tab to take out of fullscreen once the shell shows something else (its own new tab page,
 * Settings, another Space's tab): the one shown when fullscreen began. Chrome leaves on its own
 * only when its active tab changes, and the shell's pages aren't Chrome's, so the page kept the
 * window with nothing to show it. Null to leave it be.
 */
export function leaveOnSwitch(kind: ExclusiveKind, startedOn: number | null, shown: number | null): number | null {
  return kind !== "none" && startedOn !== null && startedOn !== shown ? startedOn : null;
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
