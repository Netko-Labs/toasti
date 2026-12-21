/**
 * How the sidebar slides. One sidebar stays mounted in a layer over the
 * window's edge on its side (left, or right: Settings › Appearance) and
 * moves between its place and off that edge (clipped by the window, so it takes no pointer and sends no glass), the
 * host easing the move (`transitionMs`, mirin's `motion`): ~180 ms out of
 * the edge, ~140 ms back. It looks pinned (beside the page, on the window's
 * glass) or floating (inset, rounded, on its own glass), and changes look
 * only where nobody sees it: off the window.
 *
 * The page moves once per hide or show, never with the sidebar's frames,
 * so Chrome is configured once: showing a pinned sidebar narrows the page
 * first and the sidebar slides into the room; hiding it slides it away
 * first and the page widens when it is gone. A peek never moves the page.
 * A host without `motion` gets the sidebar's place at once.
 */
import { useEffect, useState } from "react";
import type { SidebarMode } from "../state/types.ts";
import { FLOAT_INSET, SIDEBAR_WIDTH } from "./Sidebar.tsx";

/** The gutter round the page. */
export const GUTTER = 8;
/**
 * With the sidebar hidden, the pointer rests this long on the gutter on its
 * side before it peeks out (the design picks of 2026-12-11, `peek-trigger`):
 * passing through on the way to a page's scrollbar doesn't bring it.
 */
export const PEEK_DELAY_MS = 150;
/** Coming out, and going back: ms. */
export const SHOW_MS = 180;
export const HIDE_MS = 140;
/** Off the window's edge: past the floating sidebar, its inset and its shadow. */
export const OFF = -(SIDEBAR_WIDTH + 2 * FLOAT_INSET + 40);
const offBy = (width: number): number => OFF - Math.max(0, width - SIDEBAR_WIDTH);

export interface SidebarLayout {
  /** How it looks: beside the page, or floating over it. */
  look: "pinned" | "floating";
  /** The layer's offset from the window's edge on its side: 0 in its place, `OFF` away. */
  offset: number;
  /** Its content is drawn (not while it rests off the window). */
  drawn: boolean;
  /** The page's box's inset on the sidebar's side (the other side keeps `GUTTER`). */
  pageStart: number;
  /** The move's length, for a host that eases it; none for one that can't. */
  ms: number | undefined;
}

/**
 * The sidebar's layer and the page for `mode`, `held` being the mode it
 * left while it is still sliding away (`useHeld`).
 */
export function sidebarLayout(
  mode: SidebarMode,
  held: SidebarMode,
  motion: boolean,
  pinnedWidth = SIDEBAR_WIDTH,
  floatingWidth = SIDEBAR_WIDTH,
): SidebarLayout {
  const ms = motion ? (mode === "hidden" ? HIDE_MS : SHOW_MS) : undefined;
  if (mode === "pinned") return { look: "pinned", offset: 0, drawn: true, pageStart: pinnedWidth, ms };
  if (mode === "peek") return { look: "floating", offset: 0, drawn: true, pageStart: GUTTER, ms };
  // Hidden: a pinned one slides away as it was and the page waits for it.
  if (held === "pinned") return { look: "pinned", offset: offBy(pinnedWidth), drawn: true, pageStart: pinnedWidth, ms };
  return { look: "floating", offset: offBy(floatingWidth), drawn: held === "peek", pageStart: GUTTER, ms };
}

/**
 * The mode the sidebar was in before it hid, for `ms` after it hid (while
 * it slides away); otherwise `mode`. With `ms` 0 it never waits.
 */
export function useHeld(mode: SidebarMode, ms: number): SidebarMode {
  const [held, setHeld] = useState(mode);
  useEffect(() => {
    if (mode !== "hidden" || ms === 0) {
      setHeld(mode);
      return;
    }
    const timer = setTimeout(() => setHeld(mode), ms);
    return () => clearTimeout(timer);
  }, [mode, ms]);
  return held;
}
