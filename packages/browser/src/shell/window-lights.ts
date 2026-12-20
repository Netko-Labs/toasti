/**
 * The window's controls (the traffic lights, the platform's) follow the
 * sidebar (`lights.ts`). They are hidden with it (hidden, or the page
 * fullscreen). Where the platform places them (`useWindowChrome().movable`),
 * they go to the start of its first row, on either side and in the
 * floating pane; while the sidebar slides (the host's transition, which the
 * shell doesn't see frame by frame) they are hidden, and they show where
 * it settles. Elsewhere they stay where the platform keeps them, as before.
 */
import { useWindowChrome, useHideWindowControls, useWindowControlsOrigin } from "@mirinjs/metal";
import { useEffect, useState } from "react";
import type { SidebarMode, SidebarSide } from "../state/types.ts";
import { lightsOrigin } from "./lights.ts";

/** A little past the slide's own length, for the host's last frame. */
const SETTLE_MARGIN_MS = 40;

/**
 * False for `ms` after `key` changes (from the render it changes in), then
 * true. A key that comes back before then waits again: the sidebar turned
 * round mid-slide is still moving.
 */
export function useSettled(key: string, ms: number): boolean {
  const [settled, setSettled] = useState<string | null>(key);
  const [seen, setSeen] = useState(key);
  if (seen !== key) {
    // Every change unsettles, even back to the key that last settled.
    setSeen(key);
    setSettled(null);
  }
  useEffect(() => {
    if (ms <= 0) {
      setSettled(key);
      return;
    }
    const timer = setTimeout(() => setSettled(key), ms);
    return () => clearTimeout(timer);
  }, [key, ms]);
  return ms <= 0 || settled === key;
}

export interface LightsInput {
  mac?: boolean;
  mode: SidebarMode;
  side: SidebarSide;
  floating: boolean;
  /** The page has the whole window (fullscreen). */
  filled: boolean;
  /** The window's width, 0 until it is known. */
  windowWidth: number;
  sidebarWidth: number;
  /** How long the sidebar's moves take (none: a host without motion). */
  slideMs: number | undefined;
}

/** Whether the lights are hidden now, and where they go (null: where the platform keeps them). */
export function lightsState(
  input: LightsInput,
  chrome: ReturnType<typeof useWindowChrome>,
  settled: boolean,
): { hidden: boolean; origin: { x: number; y: number } | null } {
  const away = input.mode === "hidden" || input.filled;
  const controls = chrome.titleBar === "unified" ? chrome.controls : null;
  if (!controls || chrome.movable !== true) return { hidden: away, origin: null };
  const origin = lightsOrigin(controls, input);
  // Placed only once the width is known and the sidebar has stopped moving.
  return { hidden: away || !settled || origin === null, origin };
}

/** Hide and place the window's controls for the sidebar as it is now. */
export function useWindowLights(input: LightsInput): void {
  const chrome = useWindowChrome();
  const key = `${input.side}:${input.floating ? "floating" : "pinned"}:${input.mode === "hidden" ? "away" : "out"}`;
  const settled = useSettled(key, input.slideMs === undefined ? 0 : input.slideMs + SETTLE_MARGIN_MS);
  const { hidden, origin } = lightsState(input, chrome, settled);
  useWindowControlsOrigin(origin);
  useHideWindowControls(hidden);
}
