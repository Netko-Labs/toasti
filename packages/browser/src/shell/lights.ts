/**
 * Where the sidebar's first row sits so the window's controls (the traffic
 * lights, drawn by the platform: `useWindowChrome().controls`) line up with
 * it: the row of page buttons centred on the lights' middle line, and the
 * sidebar's content starting where the first light does.
 *
 * Where the platform places the lights (`useWindowChrome().movable` on
 * macOS and Dashi's dashi-chrome-v1 version 6), the lights follow the sidebar (`lightsOrigin`),
 * pinned or in the floating pane as it peeks in, laid out there as the
 * pinned sidebar is in the window. On the left they start its first row
 * (where they always were); on the right they end it, in the window's
 * top-right corner (the pane's, peeking), as far in from the right edge as
 * they are from the left one on the left, after the page buttons
 * (`lightsAtEnd`). Dashi draws them in their own order either way.
 * Elsewhere (an older Dashi) they can't be moved, so the sidebar moves to
 * them at the window's top-left, pinned or floating; a sidebar on the right
 * keeps its own padding and the lights stay over the page's corner.
 *
 * Dashi reports the lights' area with its margins, `0,0,76,38`
 * (dashi-comp's `render/titlebar.rs`, `CONTROLS`): the lights are centred
 * on that strip's height; across it they are 12 px round, centred 20 px
 * apart from 20 px in, so the first starts 14 px in and the last ends
 * 66 px in (10 px before the strip's right). Without controls (a standard title bar) the sidebar
 * keeps its own padding.
 */
import type { Bounds } from "@mirinjs/metal";
import type { SidebarSide } from "../state/types.ts";

/** The row of page buttons, and the sidebar's own padding where no controls sit in it. */
export const ROW = 28;
const PAD_TOP = 12;
const PAD_X = 10;
/** The floating sidebar's inset from the window's edges. */
export const FLOAT_INSET = 8;
/** The first light's left edge from the controls' area's left (Dashi: 20 px centre less its 6 px radius). */
export const LIGHTS_LEFT = 14;
/** From the first light's left edge to the last one's right (Dashi: three 12 px lights, centres 20 px apart). */
export const LIGHTS_SPAN = 52;
/** The least room above the row inside a floating sidebar. */
const FLOAT_PAD_TOP = 2;
/** Room between the lights and the row's first button. */
export const LIGHTS_GAP = 8;

export interface SidebarFrame {
  /** Where the sidebar starts in its layer (the floating one is inset). */
  top: number;
  left: number;
  /** Its padding above the first row, and at its sides. */
  padTop: number;
  padX: number;
}

/**
 * The sidebar's frame, given the window's controls (null: none sit in it),
 * whether it floats, and whether the platform places the lights where the
 * sidebar wants them (`placed`), so that the controls' place doesn't matter,
 * only their size.
 */
export function sidebarFrame(controls: Bounds | null, floating: boolean, placed = false): SidebarFrame {
  const left = floating ? FLOAT_INSET : 0;
  if (!controls) {
    return { top: floating ? FLOAT_INSET : 0, left, padTop: PAD_TOP, padX: PAD_X };
  }
  if (placed) {
    // The pinned sidebar's first row as it always was in the window; floating, the same in the pane.
    const home = sidebarFrame({ ...controls, x: 0, y: 0 }, false);
    return { ...home, top: floating ? FLOAT_INSET : 0, left };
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

/**
 * Whether the first row ends with the lights rather than starting with them: a sidebar on the right
 * where the platform places them. The page buttons then come first.
 */
export const lightsAtEnd = (side: SidebarSide, placed: boolean): boolean => placed && side === "right";

/**
 * The room the first row keeps for the lights: from where it starts to past the lights and a gap
 * (placed on the right: the same room, at the row's end).
 */
export function lightsReserve(controls: Bounds | null, rowStart: number, placed: boolean): number {
  if (!controls) return 0;
  if (placed) return controls.width - LIGHTS_LEFT + LIGHTS_GAP;
  return Math.max(0, controls.x + controls.width - rowStart + LIGHTS_GAP);
}

/** How wide the sidebar's layer is: the floating one has its inset on both sides. */
export const layerWidth = (sidebarWidth: number, floating: boolean): number =>
  floating ? sidebarWidth + 2 * FLOAT_INSET : sidebarWidth;

/**
 * Where the platform should put the lights' area (its top-left, window
 * pixels) for a sidebar `sidebarWidth` wide on `side` of a window
 * `windowWidth` wide, pinned or floating, centred on its first row: on
 * the left at the row's start, the first light where the row's content
 * starts; on the right at its end, the last light where the content ends
 * (the window's top-right corner, mirroring the left: the area itself is
 * not symmetric, so it is placed by the lights). Null while the window's
 * width isn't known.
 */
export function lightsOrigin(
  controls: Bounds,
  { side, floating, windowWidth, sidebarWidth, mac }: { side: SidebarSide; floating: boolean; windowWidth: number; sidebarWidth: number; mac?: boolean },
): { x: number; y: number } | null {
  if (windowWidth <= 0) return null;
  if (mac) {
    // AppKit reports the buttons themselves, without Dashi's surrounding strip.
    const inset = floating ? FLOAT_INSET : 0;
    const x = side === "left" ? inset + PAD_X : windowWidth - inset - PAD_X - controls.width;
    return { x: Math.max(0, x), y: Math.round(inset + PAD_TOP + (ROW - controls.height) / 2) };
  }
  const layerX = side === "left" ? 0 : windowWidth - layerWidth(sidebarWidth, floating);
  const frame = sidebarFrame(controls, floating, true);
  const y = Math.round(frame.top + frame.padTop + ROW / 2 - controls.height / 2);
  if (side === "left") return { x: Math.max(0, Math.round(layerX + frame.left + frame.padX - LIGHTS_LEFT)), y };
  // The layer's inset and padding are the same on its right (`layerWidth`).
  const contentEnd = layerX + layerWidth(sidebarWidth, floating) - frame.left - frame.padX;
  const x = Math.round(contentEnd - LIGHTS_SPAN - LIGHTS_LEFT);
  return { x: Math.max(0, Math.min(windowWidth - controls.width, x)), y };
}
