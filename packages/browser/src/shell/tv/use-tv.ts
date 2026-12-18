/**
 * The TV's hands in the shell (`state/tv.ts`): the ring's place on each screen, the window's keys
 * turned into presses, a pointer's press on a tile, the size pages start at, and what the remote's
 * touch surface is for, said to Dashi as the screen changes (`bridge/tv-touch.ts`).
 */
import type { WindowKeyInfo } from "@mirinjs/metal";
import { useCallback, useEffect, useRef, useState } from "react";
import type { TvTouch } from "../../bridge/tv-touch.ts";
import type { Platform } from "../../platform.ts";
import { TV_START_STATE, touchUse, tvKey, tvPassKeys, tvPressOf, tvScreen, type TvPress, type TvScreen, type TvState } from "../../state/tv.ts";
import { tvZoomAsk } from "../../state/tv-zoom.ts";
import type { Action, BrowserState } from "../../state/types.ts";

/** What the shell is given to be a TV's browser (`main.tsx`). */
export interface TvOptions {
  /** Back on Start: out of Toasti, which keeps running (the window steps aside for the TV's home). */
  onLeave?: () => void;
  /** Tells Dashi what touch is for; none off Dashi, and in tests. */
  touch?: TvTouch;
}

export interface TvHands {
  screen: TvScreen;
  tv: TvState;
  /** A key of the window's: true when the TV's screen took it. */
  key(key: WindowKeyInfo): boolean;
  /** A pointer pressed something: the ring goes there (`patch`) and it is chosen. */
  pick(patch: Partial<TvState>): void;
  /** The pill at a page's top edge. */
  openMenu(): void;
  /** The keys the shell takes from a page that has the keyboard. */
  passKeys: string[];
}

export function useTv(options: TvOptions | undefined, state: BrowserState, dispatch: (action: Action) => void, platform: Platform): TvHands | null {
  const on = options !== undefined;
  const [tv, setTv] = useState<TvState>(TV_START_STATE);
  const screen = tvScreen(state, tv);
  const press = useCallback(
    (from: TvState, what: TvPress): boolean => {
      const step = tvKey(state, from, what, platform);
      setTv(step.tv);
      for (const action of step.actions) dispatch(action);
      if (step.leave) options?.onLeave?.();
      return step.handled;
    },
    [state, platform, dispatch, options],
  );
  // The remote's touch surface: a pointer on a page, the ring's steps on Toasti's own screens.
  const touch = options?.touch;
  useEffect(() => {
    if (on) touch?.ask(touchUse(screen));
  }, [on, touch, screen]);
  // A page starts at the TV's size, asked once a run for each site (`state/tv-zoom.ts`).
  const asked = useRef(new Set<string>());
  useEffect(() => {
    if (!on) return;
    const ask = tvZoomAsk(state, asked.current);
    if (!ask) return;
    asked.current.add(ask.host);
    dispatch(ask.action);
  }, [on, state, dispatch]);
  if (!on) return null;
  return {
    screen,
    tv,
    key: (key) => press(tv, tvPressOf(key)),
    pick: (patch) => void press({ ...tv, ...patch }, { kind: "choose", held: false }),
    openMenu: () => void press(tv, { kind: "menu" }),
    passKeys: tvPassKeys(screen),
  };
}
