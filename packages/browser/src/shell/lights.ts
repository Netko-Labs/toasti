/**
 * Where the sidebar's first row sits so the window's controls (the traffic
 * lights, drawn by the platform: `useWindowChrome().controls`) line up with
 * it: the row of page buttons centred on the lights' middle line, and the
 * sidebar's content starting where the first light does, pinned or
 * floating. The lights can't be moved (dashi-chrome-v1 has no request for
 * it), so the sidebar moves to them.
 *
 * Dashi reports the lights' area with its margins, `0,0,76,38`
 * (dashi-comp's `render/titlebar.rs`, `CONTROLS`): the lights are centred
 * in that strip, and the first (close, 12 px round, centred 20 px in)
 * starts 14 px in. Without controls (a standard title bar) the sidebar
 * keeps its own padding.
 */
import type { Bounds } from "@mirinjs/metal";

/** The row of page buttons, and the sidebar's own padding where no controls sit in it. */
export const ROW = 28;
const PAD_TOP = 12;
const PAD_X = 10;
/** The floating sidebar's inset from the window's edges. */
export const FLOAT_INSET = 8;
/** The first light's left edge from the controls' area's left (Dashi: 20 px centre less its 6 px radius). */
export const LIGHTS_LEFT = 14;
/** The least room above the row inside a floating sidebar. */
const FLOAT_PAD_TOP = 2;

export interface SidebarFrame {
  /** Where the sidebar starts in the window (the floating one is inset). */
  top: number;
  left: number;
  /** Its padding above the first row, and at its sides. */
  padTop: number;
  padX: number;
}

/** The sidebar's frame, given the window's controls (null: none sit in it) and whether it floats. */
export function sidebarFrame(controls: Bounds | null, floating: boolean): SidebarFrame {
  const left = floating ? FLOAT_INSET : 0;
  if (!controls) {
    return { top: floating ? FLOAT_INSET : 0, left, padTop: PAD_TOP, padX: PAD_X };
  }
  const middle = controls.y + controls.height / 2;
  const rowTop = middle - ROW / 2;
  // Floating, the pane comes up as far as it must for the row to keep the lights' line.
  const top = floating ? Math.max(0, Math.min(FLOAT_INSET, rowTop - FLOAT_PAD_TOP)) : 0;
  return {
    top,
    left,
    padTop: Math.max(0, rowTop - top),
    padX: Math.max(4, controls.x + LIGHTS_LEFT - left),
  };
}
