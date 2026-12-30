/**
 * The Favorites: squircle tiles under the address, four to a row and two rows at most
 * (docs/decisions.md, 2026-12-30). Past that the last tile is a `+N` that opens the rest under
 * them, scrolling past two rows (`favorites-overflow`). A Favorite whose site plays is one tile
 * two slots wide, its site and its speaker, so a miss on mute never opens it (`hit-targets`).
 */
import { Text, View } from "@mirinjs/metal";
import { useContext, useState } from "react";
import { currentSpace } from "../state/reduce.ts";
import { favoritePlaying, favoriteTab } from "../state/spaces.ts";
import type { Action, BrowserState, Pin, Tab } from "../state/types.ts";
import { HEIGHT, RADIUS, SPACE, TYPE, useTheme } from "../theme.ts";
import { HoverCards, useHoverTarget } from "./hover-card.ts";
import { Icon } from "./icons.tsx";
import { Favicon } from "./parts.tsx";
import { favoriteRows, favoriteShelf, SHELF_ROWS, TILE_GAP, tileWidth } from "./sidebar-fit.ts";
import { Squircle } from "./Squircle.tsx";

type Dispatch = (action: Action) => void;

const TILE_HEIGHT = HEIGHT.large;
const TILE_RADIUS = 14;

export function Favorites({ state, dispatch, width }: { state: BrowserState; dispatch: Dispatch; width: number }): React.ReactElement {
  const [open, setOpen] = useState(false);
  const space = currentSpace(state);
  const openTabs = new Map(state.pins.map((pin) => [pin.id, favoriteTab(space, pin)] as const));
  const active = state.pins.find((pin) => openTabs.get(pin.id)?.id === space.active);
  // Keep the hidden row's mute control available, even after the tab goes quiet.
  const playing = new Map(
    state.pins.map((pin) => {
      const tab = openTabs.get(pin.id);
      return [pin.id, tab?.audible || tab?.muted ? tab : favoritePlaying(state, pin)] as const;
    }),
  );
  const loud = new Set(state.pins.filter((pin) => playing.get(pin.id)).map((pin) => pin.id));
  const { rows, overflow } = favoriteShelf(state.pins, loud, active?.id);
  const isOpen = open && overflow.length > 0;
  const row = (pins: readonly Pin[], index: number, more = false) => {
    let slot = 0;
    const tiles = pins.map((pin) => {
      const span = loud.has(pin.id) ? 2 : 1;
      const at = slot;
      slot += span;
      return (
        <Favorite key={pin.id} pin={pin} width={tileWidth(width, at, span)} active={pin === active} playing={playing.get(pin.id) ?? null} dispatch={dispatch} />
      );
    });
    return (
      <View key={index} style={{ flexDirection: "row", gap: TILE_GAP }}>
        {tiles}
        {more ? <More count={overflow.length} width={tileWidth(width, slot)} isOpen={isOpen} onPress={() => setOpen(!open)} /> : null}
      </View>
    );
  };
  return (
    <View style={{ gap: TILE_GAP }}>
      {rows.map((pins, index) => row(pins, index, overflow.length > 0 && index === rows.length - 1))}
      {isOpen ? (
        <View
          accessibilityLabel="More Favorites"
          style={{ gap: TILE_GAP, maxHeight: SHELF_ROWS * (TILE_HEIGHT + TILE_GAP) - TILE_GAP, overflow: "scroll" }}
        >
          {favoriteRows(overflow, loud).rows.map((pins, index) => row(pins, index))}
        </View>
      ) : null}
    </View>
  );
}

/** One Favorite: its favicon opens it; playing, a speaker beside it mutes the tab that plays it. */
function Favorite({
  pin,
  width,
  active,
  playing,
  dispatch,
}: {
  pin: Pin;
  width: number;
  active: boolean;
  playing: Tab | null;
  dispatch: Dispatch;
}): React.ReactElement {
  const theme = useTheme();
  const [isOver, setOver] = useState(false);
  const hover = useHoverTarget(useContext(HoverCards), `pin:${pin.id}`, { title: pin.title, url: pin.url });
  return (
    <View
      onContextMenu={(event) => dispatch({ type: "openPinMenu", pin: pin.id, x: event.x, y: event.y })}
      style={{ width, height: TILE_HEIGHT, flexShrink: 0, flexDirection: "row", alignItems: "center" }}
    >
      <Squircle width={width} height={TILE_HEIGHT} radius={TILE_RADIUS} color={active ? theme.active : isOver ? theme.fieldHover : theme.field} />
      <View
        accessibilityRole="button"
        accessibilityLabel={pin.title}
        accessibilityState={{ selected: active }}
        onLayout={hover.onLayout}
        onHoverChange={(over) => {
          setOver(over);
          hover.onHoverChange(over);
        }}
        onPress={() => dispatch({ type: "openPin", pin: pin.id })}
        style={{ flex: 1, height: TILE_HEIGHT, borderRadius: TILE_RADIUS, alignItems: "center", justifyContent: "center" }}
      >
        <Favicon favicon={pin.favicon} size={20} />
      </View>
      {playing ? (
        <View
          accessibilityRole="button"
          accessibilityLabel={playing.muted ? `Unmute ${pin.title}` : `Mute ${pin.title}`}
          onPress={() => dispatch({ type: "mute", tab: playing.id, muted: !playing.muted })}
          style={{
            flex: 1,
            height: TILE_HEIGHT - 2 * SPACE.xs,
            marginRight: SPACE.xs,
            borderRadius: RADIUS.item,
            alignItems: "center",
            justifyContent: "center",
            hoverBackgroundColor: theme.fieldHover,
          }}
        >
          <Icon name={playing.muted ? "muted" : "sound"} size={16} color={playing.muted ? theme.mute : theme.accentInk} weight={playing.muted ? "regular" : "fill"} />
        </View>
      ) : null}
    </View>
  );
}

function More({ count, width, isOpen, onPress }: { count: number; width: number; isOpen: boolean; onPress: () => void }): React.ReactElement {
  const theme = useTheme();
  const [isOver, setOver] = useState(false);
  return (
    <View
      accessibilityRole="button"
      accessibilityLabel={isOpen ? "Hide the other Favorites" : `${count} more Favorites`}
      accessibilityState={{ expanded: isOpen }}
      onHoverChange={setOver}
      onPress={onPress}
      style={{ width, height: TILE_HEIGHT, flexShrink: 0, borderRadius: TILE_RADIUS, alignItems: "center", justifyContent: "center" }}
    >
      <Squircle width={width} height={TILE_HEIGHT} radius={TILE_RADIUS} color={isOpen || isOver ? theme.fieldHover : theme.field} />
      {isOpen ? (
        <Icon name="chevronDown" size={14} color={theme.ink} weight="bold" />
      ) : (
        <Text style={{ fontSize: TYPE.caption, fontWeight: "semibold", color: theme.mute }}>{`+${count}`}</Text>
      )}
    </View>
  );
}
