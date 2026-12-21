/** How big the sidebar's rows are (Settings › Appearance › Tab rows). */
import { createContext } from "react";
import type { TabRows } from "../state/types.ts";
import { TYPE } from "../theme.ts";

export interface RowSize {
  height: number;
  /** Titles and the address. */
  text: number;
  /** Headings and counts. */
  caption: number;
}

export const ROW_SIZES: Record<TabRows, RowSize> = {
  snug: { height: 28, text: TYPE.row, caption: TYPE.caption },
  roomy: { height: 34, text: TYPE.row, caption: TYPE.caption },
  large: { height: 40, text: 15, caption: 13 },
};

export const RowSizes = createContext(ROW_SIZES.roomy);
