/** Where the "Sidebar colour" panel stands (`GlassPanel.tsx`). */
import { FLOAT_INSET, pinnedSidebarWidth, SIDEBAR_WIDTH } from "./Sidebar.tsx";
import { GUTTER } from "./slide.ts";

export const PANEL_WIDTH = 276;
/** Between the panel and the sidebar, or the window's edge. */
const GAP = 12;
/** What the panel keeps clear of the window's edges. */
export const MARGIN = 8;
/** Clear of the Mac's window buttons. */
export const MAC_TOP = 44;
/** About the panel's height with Opacity and Blur showing. */
export const PANEL_HEIGHT = 636;
/** Where the panel stands: from which edge of the window, how far, how wide, and whether it must scroll. */
export interface PanelPlace {
  edge: "left" | "right";
  offset: number;
  width: number;
  /** The window is shorter than the panel: it fills the height and scrolls. */
  tight: boolean;
  /** Keep the native window controls clear. AppKit controls the blur. */
  mac?: boolean;
}

/**
 * Beside the sidebar, on its side: past a pinned one, past a peeking one
 * and its inset, or by the window's edge when it is hidden. A window too
 * narrow for that keeps the panel inside it (over the sidebar), and one
 * narrower than the panel narrows it.
 */
export function panelPlace(o: {
  side: "left" | "right";
  sidebar: "pinned" | "floating" | "hidden";
  windowWidth: number;
  windowHeight: number;
  mac?: boolean;
  /** How wide the sidebar is drawn, where the person picked its width. */
  sidebarWidth?: number;
}): PanelPlace {
  const pinned = o.sidebarWidth ?? pinnedSidebarWidth(o.windowWidth, o.mac === true);
  const beside = o.sidebar === "pinned" ? pinned : o.sidebar === "floating" ? (o.sidebarWidth ?? SIDEBAR_WIDTH) + 2 * FLOAT_INSET : GUTTER;
  const known = o.windowWidth > 0;
  const width = known ? Math.min(PANEL_WIDTH, Math.max(160, o.windowWidth - 2 * MARGIN)) : PANEL_WIDTH;
  let offset = beside + GAP;
  if (known && offset + width + MARGIN > o.windowWidth) offset = Math.max(MARGIN, o.windowWidth - width - MARGIN);
  const height = PANEL_HEIGHT + 14 + (o.mac ? MAC_TOP : 14);
  return { edge: o.side, offset, width, tight: o.windowHeight > 0 && o.windowHeight < height, ...(o.mac ? { mac: true } : {}) };
}
