import type { KeyDownInfo } from "@mirinjs/metal";
import { useCallback, useEffect, useRef } from "react";

/** What the window's keys ask first (`Shell.tsx`): the grip with the keyboard, if one has it. */
export interface KeySlot {
  current: ((key: KeyDownInfo) => boolean) | null;
}

/** Gives a grip the window's keys while it has the keyboard, always through its latest `onKey`. */
export function useGripKeys(slot: KeySlot, onKey: (key: KeyDownInfo) => boolean): (focused: boolean) => void {
  const latest = useRef(onKey);
  latest.current = onKey;
  const mine = useRef((key: KeyDownInfo): boolean => latest.current(key));
  const take = useCallback(
    (focused: boolean) => {
      if (focused) slot.current = mine.current;
      else if (slot.current === mine.current) slot.current = null;
    },
    [slot],
  );
  useEffect(() => () => take(false), [take]);
  return take;
}
