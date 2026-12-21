/** Which control the arrows walk: the one with the keyboard, while the window hears the keys. */
import type { WindowKeyInfo } from "@mirinjs/metal";
import { useRef } from "react";

/** `by`: how many steps, with its sign. */
export type Nudge = (by: number, vertical: boolean) => void;

export interface Nudges {
  /** A control's focus handler; `nudge` is this render's, so it steps from the value shown. */
  on: (control: string, nudge: Nudge) => (focused: boolean) => void;
  /** Whether the key was an arrow for the control that has the keyboard. */
  take: (key: WindowKeyInfo) => boolean;
}

export function useNudges(): Nudges {
  const kept = useRef<{ focused: string | null; steps: Map<string, Nudge> }>({ focused: null, steps: new Map() });
  const { current } = kept;
  return {
    on: (control, nudge) => {
      current.steps.set(control, nudge);
      return (focused) => {
        if (focused) current.focused = control;
        else if (current.focused === control) current.focused = null;
      };
    },
    take: ({ key, shift }) => {
      const by = key === "arrowright" || key === "arrowup" ? 1 : key === "arrowleft" || key === "arrowdown" ? -1 : 0;
      const step = current.focused === null ? undefined : current.steps.get(current.focused);
      if (by === 0 || !step) return false;
      step(by * (shift ? 4 : 1), key === "arrowup" || key === "arrowdown");
      return true;
    },
  };
}
