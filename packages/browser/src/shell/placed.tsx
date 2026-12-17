/**
 * A popup's frame, placed by `placePopup` (`state/place.ts`): its content is measured as it is drawn
 * (rows, lines, a zoom row: whatever it holds), the popup is placed again from that and from the
 * window's size whenever either changes, and what doesn't fit scrolls inside it, taking the wheel.
 */
import { type Bounds, ScrollView, View } from "@mirinjs/metal";
import { useState } from "react";
import { type Box, type PlaceOptions, type Placement, placePopup, type Size } from "../state/place.ts";

/**
 * Where a popup of `estimate` (its size before it is measured) goes at `anchor` in a window of
 * `bounds`; `chrome` is what its frame adds round the content (padding and border, both sides).
 */
export function usePlaced(
  anchor: Box,
  estimate: Size,
  bounds: Size,
  chrome: number,
  options?: PlaceOptions,
): { at: Placement; onContent: (bounds: Bounds) => void; inner: number } {
  const [measured, setMeasured] = useState<number | null>(null);
  const height = (measured ?? Math.max(0, estimate.height - chrome)) + chrome;
  const at = placePopup(anchor, { width: estimate.width, height }, bounds, options);
  const onContent = (content: Bounds): void => setMeasured((was) => (was !== null && Math.abs(was - content.height) < 0.5 ? was : content.height));
  return { at, onContent, inner: Math.max(0, at.height - chrome) };
}

/** A popup's content, scrolling inside `inner` when it is taller (`usePlaced`). */
export function PlacedContent({
  inner,
  onContent,
  onShown,
  children,
}: {
  inner: number;
  onContent: (bounds: Bounds) => void;
  /** Once it is laid out, and each time its box changes: a list scrolls to its chosen row then. */
  onShown?: () => void;
  children: React.ReactNode;
}): React.ReactElement {
  return (
    <ScrollView style={{ maxHeight: inner }} {...(onShown ? { onLayout: onShown } : {})}>
      <View onLayout={onContent}>{children}</View>
    </ScrollView>
  );
}
