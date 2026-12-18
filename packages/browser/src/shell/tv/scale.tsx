/** The TV's unit for the views under it (`theme-tv.ts`): `usePt()(12)` is twelve points in this window's pixels. */
import { createContext, useContext } from "react";

export const TvUnit = createContext(2);

/** Points to whole pixels; a hairline never rounds to nothing. */
export function usePt(): (points: number) => number {
  const unit = useContext(TvUnit);
  return (points) => (points === 0 ? 0 : Math.max(1, Math.round(points * unit)));
}
