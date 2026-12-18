/**
 * Toasti on a TV (docs/decisions.md, "Toasti on a TV"): the layer over the page area that draws
 * Toasti's own screens for a remote. Start, Typing and the tabs take the whole screen; the menu
 * lies over the page; on a page there is only the pill a pointer brings from the top edge.
 */
import type { Platform } from "../../platform.ts";
import type { BrowserState } from "../../state/types.ts";
import { tvUnit } from "../../theme-tv.ts";
import type { Size } from "../size.ts";
import { TvMenu } from "./Menu.tsx";
import { TvPagePill } from "./PagePill.tsx";
import { TvUnit } from "./scale.tsx";
import { TvStart } from "./Start.tsx";
import { TvTabs } from "./Tabs.tsx";
import { TvTyping } from "./Typing.tsx";
import type { TvHands } from "./use-tv.ts";

/** A 1080p TV, until the window says its size. */
export const TV_WINDOW: Size = { width: 1920, height: 1080 };

export function TvLayer({ hands, state, platform, window }: { hands: TvHands; state: BrowserState; platform: Platform; window: Size }): React.ReactElement {
  const { screen, tv, pick } = hands;
  return (
    <TvUnit.Provider value={tvUnit(window.width > 0 && window.height > 0 ? window : TV_WINDOW)}>
      {screen === "start" ? <TvStart state={state} at={tv.start} onPick={(start) => pick({ start })} /> : null}
      {screen === "typing" ? <TvTyping state={state} platform={platform} at={tv.keys} onPick={(keys) => pick({ keys })} /> : null}
      {screen === "menu" ? <TvMenu state={state} at={tv.menu} onPick={(menu) => pick({ menu })} /> : null}
      {screen === "tabs" ? <TvTabs state={state} at={tv.tabs} onPick={(tabs) => pick({ tabs })} /> : null}
      {screen === "page" ? <TvPagePill onMenu={hands.openMenu} /> : null}
    </TvUnit.Provider>
  );
}
