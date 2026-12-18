/** The tabs on a TV, opened from the menu: a new one, then every open page as a card, four across, the newest first (`tvTabCards`). */
import { Text, View } from "@mirinjs/metal";
import { TV_TAB_COLUMNS, tvTabCards } from "../../state/tv-menu.ts";
import { ringWindow } from "../../state/tv-ring.ts";
import type { BrowserState } from "../../state/types.ts";
import { useTheme } from "../../theme.ts";
import { TV_RING_ROOM, TV_SPACE, TV_TAB_SIZE, TV_TYPE } from "../../theme-tv.ts";
import { TabCard } from "./Start.tsx";
import { TvRowRest, TvScreenFrame } from "./parts.tsx";
import { usePt } from "./scale.tsx";

export const TABS_HINT = "Swipe to move · Press to show · Back to the menu";

export function TvTabs({ state, at, onPick }: { state: BrowserState; at: number; onPick: (at: number) => void }): React.ReactElement {
  const theme = useTheme();
  const pt = usePt();
  const cards = tvTabCards(state);
  const shown = Math.max(0, Math.min(at, cards.length - 1));
  const rows = Math.ceil(cards.length / TV_TAB_COLUMNS);
  // The rows in sight follow the ring: more tabs than fit scroll a row at a time.
  const first = ringWindow(0, Math.floor(shown / TV_TAB_COLUMNS), rows, TV_TAB_SIZE.rows);
  const open = cards.length - 1;
  return (
    <TvScreenFrame hint={TABS_HINT}>
      <View style={{ flexDirection: "row", alignItems: "baseline", gap: pt(TV_SPACE.md), paddingLeft: pt(TV_RING_ROOM), paddingBottom: pt(TV_SPACE.lg) }}>
        {/* Each in a box of its own: a one-line text is as wide as its box (mirin), and two in a row would share it by halves. */}
        <View style={{ flexShrink: 0 }}>
          <Text numberOfLines={1} style={{ fontSize: pt(TV_TYPE.title), fontFamily: "display", fontWeight: "semibold", color: theme.ink }}>
            Tabs
          </Text>
        </View>
        <View style={{ flexShrink: 0 }}>
          <Text numberOfLines={1} style={{ fontSize: pt(TV_TYPE.label), fontWeight: "medium", color: theme.mute }}>
            {open === 1 ? "1 open" : `${open} open`}
          </Text>
        </View>
      </View>
      <View style={{ gap: pt(TV_TAB_SIZE.gap) }}>
        {Array.from({ length: Math.min(TV_TAB_SIZE.rows, rows - first) }, (_, index) => {
          const row = first + index;
          const tiles = cards.slice(row * TV_TAB_COLUMNS, (row + 1) * TV_TAB_COLUMNS);
          return (
            <View key={row} style={{ flexDirection: "row", gap: pt(TV_TAB_SIZE.gap) }}>
              {tiles.map((tile, column) => {
                const here = row * TV_TAB_COLUMNS + column;
                return <TabCard key={tile.id} tile={tile} on={here === shown} onPress={() => onPick(here)} height={TV_TAB_SIZE.card} />;
              })}
              <TvRowRest cells={TV_TAB_COLUMNS - tiles.length} />
            </View>
          );
        })}
      </View>
    </TvScreenFrame>
  );
}
