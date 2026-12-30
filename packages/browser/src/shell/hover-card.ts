/**
 * When the sidebar's hover card shows (`HoverCard.tsx`): after the pointer rests on a tab, a
 * Favorite or the address, at once when it moves on from one that shows. Hover changes come in no
 * set order, so a leave only counts from the thing that is pointed at.
 */
import type { Bounds } from "@mirinjs/metal";
import { createContext, useCallback, useEffect, useMemo, useRef, useState } from "react";

export interface HoverTarget {
  title: string;
  /** Empty for a button (an extension's), which is only named. */
  url: string;
  /** What else is worth saying: asleep, playing. */
  note?: string;
  at: Bounds;
}

/** The pointer came onto the thing named `key` (with what to show), or left it (null). */
export type PointAt = (key: string, target: HoverTarget | null) => void;

export const HoverCards = createContext<PointAt>(() => {});

export const REST_MS = 550;
/** Moving between rows, the next card comes at once for this long. */
export const WARM_MS = 250;

/** The timing alone, with its clock given: `show` is called with each card, or null. */
export class HoverRest {
  #key: string | null = null;
  #shown = false;
  #warmUntil = 0;
  #timer: ReturnType<typeof setTimeout> | null = null;

  constructor(
    readonly show: (target: HoverTarget | null) => void,
    readonly now: () => number = Date.now,
  ) {}

  point: PointAt = (key, target) => {
    if (target) {
      this.#key = key;
      this.#wait(this.#shown || this.now() < this.#warmUntil ? 0 : REST_MS, () => {
        this.#shown = true;
        this.show(target);
      });
    } else if (this.#key === key) {
      this.#key = null;
      this.#wait(0, () => {
        if (this.#shown) this.#warmUntil = this.now() + WARM_MS;
        this.#away();
      });
    }
  };

  /** A press, a key or a menu: the card goes, and the pointer must rest again. */
  drop = (): void => {
    this.#key = null;
    this.#warmUntil = 0;
    this.#stop();
    this.#away();
  };

  #away(): void {
    if (!this.#shown) return;
    this.#shown = false;
    this.show(null);
  }

  #stop(): void {
    if (this.#timer !== null) clearTimeout(this.#timer);
    this.#timer = null;
  }

  #wait(ms: number, then: () => void): void {
    this.#stop();
    this.#timer = setTimeout(() => {
      this.#timer = null;
      then();
    }, ms);
  }
}

/** The card to draw, and what the sidebar points with. The card goes whenever `reset` changes. */
export function useHoverCard(reset: string): { card: HoverTarget | null; point: PointAt } {
  const [card, setCard] = useState<HoverTarget | null>(null);
  const rest = useMemo(() => new HoverRest(setCard), []);
  // biome-ignore lint/correctness/useExhaustiveDependencies: dropped as `reset` changes, and at the end
  useEffect(() => rest.drop, [rest, reset]);
  return { card, point: rest.point };
}

/** `onHoverChange` and `onLayout` for a view with a card of its own. */
export function useHoverTarget(point: PointAt, key: string, what: Omit<HoverTarget, "at"> | null): {
  onLayout: (bounds: Bounds) => void;
  onHoverChange: (hovered: boolean) => void;
} {
  const at = useRef<Bounds | null>(null);
  const onLayout = useCallback((bounds: Bounds) => {
    at.current = bounds;
  }, []);
  return {
    onLayout,
    onHoverChange: (hovered) => point(key, hovered && what && at.current ? { ...what, at: at.current } : null),
  };
}
