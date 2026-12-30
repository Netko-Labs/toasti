/** Dragging a button to another place in its row: the others make room as it goes, and it stays where it is let go. */
import type { PointerInfo } from "@mirinjs/metal";
import { useRef, useState } from "react";
import { pastSlop } from "./drag.ts";

/** `ids` with `id` at the place `to`. */
export function movedTo(ids: readonly string[], id: string, to: number): string[] {
  const rest = ids.filter((each) => each !== id);
  return [...rest.slice(0, to), id, ...rest.slice(to)];
}

export interface OrderDrag {
  /** The order to draw. */
  order: readonly string[];
  held: string | null;
  onPointer: (id: string, event: PointerInfo) => void;
  /** Whether the press that just ended was a click, not the end of a drag. */
  isClick: () => boolean;
}

export function useOrderDrag(
  ids: readonly string[],
  /** The place a window point is on, or null off the row: the button goes back to its own. */
  placeAt: (x: number, y: number) => number | null,
  /** It was let go before `before` (null: at the end). */
  onMove: (id: string, before: string | null) => void,
): OrderDrag {
  const press = useRef<{ x: number; y: number; to: number | null } | null>(null);
  const dragged = useRef(false);
  const [held, setHeld] = useState<{ id: string; to: number } | null>(null);
  return {
    order: held ? movedTo(ids, held.id, held.to) : ids,
    held: held?.id ?? null,
    onPointer: (id, event) => {
      if (event.phase === "down") {
        press.current = { x: event.x, y: event.y, to: null };
        dragged.current = false;
        return;
      }
      const at = press.current;
      if (!at) return;
      const own = ids.indexOf(id);
      if (event.phase === "move") {
        if (at.to === null && !pastSlop(at, event.x, event.y)) return;
        dragged.current = true;
        const to = placeAt(event.x, event.y) ?? own;
        if (to === at.to) return;
        at.to = to;
        setHeld({ id, to });
        return;
      }
      press.current = null;
      if (at.to === null) return;
      setHeld(null);
      if (own >= 0 && at.to !== own) onMove(id, ids.filter((each) => each !== id)[at.to] ?? null);
    },
    isClick: () => {
      const click = !dragged.current;
      dragged.current = false;
      return click;
    },
  };
}
