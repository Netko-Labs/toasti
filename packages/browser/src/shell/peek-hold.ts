/**
 * The floating sidebar stays out while the pointer is on the window's
 * controls in it. The platform draws the lights and takes the pointer over
 * them (Dashi's compositor does), so the window hears the pointer leave as
 * it reaches them, as if it had left the window, and the peek would go away
 * before a light could be pressed. So a leave of the window from just
 * around the lights (`lightsZone`) holds the peek; it goes once the
 * pointer comes back onto the window off the sidebar, as any leave of it
 * does, and stays if it comes back onto it.
 *
 * Hover changes come in a burst (a leave of the window ends every hover at
 * once, in no set order), so they are read together once the burst is over.
 */
import type { Bounds } from "@mirinjs/metal";
import { useMemo, useRef } from "react";
import type { SidebarSide } from "../state/types.ts";
import { layerWidth, lightsOrigin } from "./lights.ts";

/** How far round the lights' area the pointer counts as going onto them. */
export const ZONE_MARGIN = 10;
/** A leave of the window this soon after the pointer left the zone still went onto the lights. */
const ZONE_GRACE_MS = 50;

export type PeekMove = "in" | "out";

/** Where the pointer is, from the sidebar's layer, the window's root and the zone round the lights. */
export class PeekHold {
  #layer = false;
  #window = true;
  #zone = false;
  #zoneLeft = Number.NEGATIVE_INFINITY;
  #held = false;

  layer(hovered: boolean): void {
    this.#layer = hovered;
  }

  window(hovered: boolean): void {
    this.#window = hovered;
  }

  zone(hovered: boolean, now: number): void {
    this.#zone = hovered;
    if (!hovered) this.#zoneLeft = now;
  }

  /** After a burst: the pointer is on the sidebar ("in"), off it ("out"), or held on the lights (null). */
  settle(now: number): PeekMove | null {
    if (this.#layer) {
      this.#held = false;
      return "in";
    }
    const ontoLights = !this.#window && (this.#zone || now - this.#zoneLeft <= ZONE_GRACE_MS);
    if (ontoLights || (this.#held && !this.#window)) {
      this.#held = true;
      return null;
    }
    this.#held = false;
    return "out";
  }
}

/**
 * The zone round the lights in the floating sidebar's layer (its own
 * pixels), inside the pane, or null where the lights aren't in it.
 */
export function lightsZone(
  controls: Bounds | null,
  { side, placed, windowWidth, sidebarWidth, mac }: { mac?: boolean; side: SidebarSide; placed: boolean; windowWidth: number; sidebarWidth: number },
): Bounds | null {
  if (!controls) return null;
  const layerX = side === "left" ? 0 : windowWidth - layerWidth(sidebarWidth, true);
  let at: { x: number; y: number } | null = { x: controls.x, y: controls.y };
  if (placed) at = lightsOrigin(controls, { mac, side, floating: true, windowWidth, sidebarWidth });
  else if (side === "right") return null;
  if (!at) return null;
  // Inside the layer: the lights sit at its top-left corner's inset, or its top-right's on the right.
  const x = Math.max(0, at.x - layerX - ZONE_MARGIN);
  const y = Math.max(0, at.y - ZONE_MARGIN);
  const right = Math.min(layerWidth(sidebarWidth, true), at.x - layerX + controls.width + ZONE_MARGIN);
  return { x, y, width: right - x, height: at.y + controls.height + ZONE_MARGIN - y };
}

export interface PeekHover {
  layer: (hovered: boolean) => void;
  window: (hovered: boolean) => void;
  zone: (hovered: boolean) => void;
}

/**
 * The hover handlers for the floating sidebar; `move` hears where the
 * pointer settled. They start afresh each time the sidebar starts floating.
 */
export function usePeekHold(floating: boolean, move: (to: PeekMove) => void): PeekHover {
  const heard = useRef(move);
  heard.current = move;
  // A new hold each time it floats again (`floating` is the key, not read inside).
  return useMemo(() => {
    const hold = new PeekHold();
    let burst: ReturnType<typeof setTimeout> | null = null;
    const after = (): void => {
      if (burst !== null) return;
      burst = setTimeout(() => {
        burst = null;
        const to = hold.settle(performance.now());
        if (to) heard.current(to);
      }, 0);
    };
    return {
      layer: (hovered) => {
        hold.layer(hovered);
        after();
      },
      window: (hovered) => {
        hold.window(hovered);
        after();
      },
      zone: (hovered) => {
        hold.zone(hovered, performance.now());
        after();
      },
    };
  }, [floating]);
}
