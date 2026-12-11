/**
 * A view's laid-out size, for layouts that fit the window or the page
 * rather than a fixed width (the first-run sheets, the command bar, the new
 * tab page): pass `onLayout` to the view that fills the space, and read
 * `size`. Until the first layout it is `initial`.
 */
import type { Bounds } from "@mirinjs/metal";
import { useCallback, useState } from "react";

export interface Size {
  width: number;
  height: number;
}

/** A roomy window, for the first frame before the layout says. */
export const ROOMY: Size = { width: 1280, height: 800 };

export function useSize(initial: Size = ROOMY): [Size, (bounds: Bounds) => void] {
  const [size, setSize] = useState<Size>(initial);
  const onLayout = useCallback((bounds: Bounds) => {
    setSize((was) => (was.width === bounds.width && was.height === bounds.height ? was : { width: bounds.width, height: bounds.height }));
  }, []);
  return [size, onLayout];
}

/** `value` kept between `low` and `high`. */
export const clamp = (value: number, low: number, high: number): number => Math.max(low, Math.min(high, value));
