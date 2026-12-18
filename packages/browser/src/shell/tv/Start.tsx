/**
 * Start on a TV: what the new tab page is from across a room. Tostada and the greeting, the search
 * pill, the favorites as round plates and the open tabs as cards, the ring on one of them
 * (`state/tv-start.ts`, `state/tv.ts`). Nothing here scrolls: it shows what fits a screen.
 */
import { Image, Text, View } from "@mirinjs/metal";
import { type RingAt, ringIn } from "../../state/tv-ring.ts";
import { startRows, tvStart, type TvStartGroup, type TvTile } from "../../state/tv-start.ts";
import type { BrowserState } from "../../state/types.ts";
import { RADIUS, useTheme } from "../../theme.ts";
import { TV_RING_ROOM, TV_SPACE, TV_START_SIZE, TV_TYPE, TV_WIDE } from "../../theme-tv.ts";
import { Icon } from "../icons.tsx";
import { greeting, longDate, TOSTADA_SIT } from "../NewTabPage.tsx";
import { Favicon } from "../parts.tsx";
import { Ringed, TvHeading, TvScreenFrame } from "./parts.tsx";
import { usePt } from "./scale.tsx";

export const START_HINT = "Swipe to move · Press to open · Back leaves Toasti";

export function TvStart({ state, at: kept, onPick }: { state: BrowserState; at: RingAt; onPick: (at: RingAt) => void }): React.ReactElement {
  const theme = useTheme();
  const pt = usePt();
  const groups = tvStart(state);
  // A tile that went (a tab closed) leaves the ring on the nearest one.
  const at = ringIn(startRows(groups).rows, kept);
  const now = new Date();
  let row = 0;
  return (
    <TvScreenFrame hint={START_HINT}>
      <View style={{ flexDirection: "row", alignItems: "center", gap: pt(TV_SPACE.md), paddingLeft: pt(TV_RING_ROOM), paddingBottom: pt(TV_SPACE.md) }}>
        {state.prefs.classic ? null : <Image source={TOSTADA_SIT} style={{ width: pt(TV_START_SIZE.mascot), height: pt(TV_START_SIZE.mascot) }} />}
        <View style={{ flexShrink: 1 }}>
          <Text numberOfLines={1} style={{ fontSize: pt(TV_TYPE.title), fontFamily: "display", fontWeight: "semibold", color: theme.ink }}>
            {greeting(now)}
          </Text>
          <Text numberOfLines={1} style={{ fontSize: pt(TV_TYPE.label), fontWeight: "medium", color: theme.mute }}>
            {longDate(now)}
          </Text>
        </View>
      </View>
      {groups.map((group) => {
        const first = row;
        row += group.rows.length;
        return <Group key={group.id} group={group} first={first} at={at} onPick={onPick} />;
      })}
    </TvScreenFrame>
  );
}

function Group({ group, first, at, onPick }: { group: TvStartGroup; first: number; at: RingAt; onPick: (at: RingAt) => void }): React.ReactElement {
  const pt = usePt();
  return (
    <View style={{ paddingBottom: pt(TV_SPACE.md) }}>
      {group.title ? <TvHeading text={group.title} /> : null}
      {group.rows.map((tiles, index) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: a group's rows keep their order
        <View key={index} style={{ flexDirection: "row", gap: pt(TV_START_SIZE.gap), paddingBottom: pt(TV_START_SIZE.gap) }}>
          {tiles.map((tile, column) => {
            const here = { row: first + index, column };
            const on = at.row === here.row && at.column === here.column;
            const pick = (): void => onPick(here);
            if (group.id === "search") return <Search key={tile.id} tile={tile} on={on} onPress={pick} />;
            if (group.id === "favorites") return <Plate key={tile.id} tile={tile} on={on} onPress={pick} />;
            return <TabCard key={tile.id} tile={tile} on={on} onPress={pick} />;
          })}
        </View>
      ))}
    </View>
  );
}

/** A tile's width: a fifth of the stage, the gaps aside. */
const tileWidth = (columns: number, gap: number): number => (TV_WIDE - (columns - 1) * gap) / columns - 2 * TV_RING_ROOM;

function Search({ tile, on, onPress }: { tile: TvTile; on: boolean; onPress: () => void }): React.ReactElement {
  const theme = useTheme();
  const pt = usePt();
  return (
    <Ringed on={on} label={tile.name} onPress={onPress} grow>
      <View
        style={{
          height: pt(TV_START_SIZE.search),
          flexDirection: "row",
          alignItems: "center",
          gap: pt(TV_SPACE.md),
          paddingHorizontal: pt(TV_SPACE.lg),
          borderRadius: RADIUS.pill,
          backgroundColor: on ? theme.pageHover : theme.pageField,
          borderWidth: 1,
          borderColor: theme.pageLine,
        }}
      >
        <Icon name="search" size={pt(TV_START_SIZE.searchIcon)} color={on ? theme.ink : theme.mute} />
        <Text numberOfLines={1} style={{ fontSize: pt(TV_TYPE.field), fontWeight: "medium", color: on ? theme.ink : theme.mute }}>
          {tile.name}
        </Text>
      </View>
    </Ringed>
  );
}

/** A favorite: its favicon on a round plate, its name under it, as on the new tab page. */
function Plate({ tile, on, onPress }: { tile: TvTile; on: boolean; onPress: () => void }): React.ReactElement {
  const theme = useTheme();
  const pt = usePt();
  const plate = pt(TV_START_SIZE.plate);
  return (
    <View style={{ width: pt(tileWidth(5, TV_START_SIZE.gap) + 2 * TV_RING_ROOM), flexShrink: 0, alignItems: "center", gap: pt(TV_SPACE.xs) }}>
      <Ringed on={on} label={tile.name} onPress={onPress}>
        <View
          style={{
            width: plate,
            height: plate,
            flexShrink: 0,
            borderRadius: RADIUS.pill,
            alignItems: "center",
            justifyContent: "center",
            backgroundColor: on ? theme.pageHover : theme.card,
            borderWidth: 1,
            borderColor: theme.pageLine,
          }}
        >
          <Favicon {...(tile.favicon ? { favicon: tile.favicon } : {})} size={pt(TV_START_SIZE.plateMark)} />
        </View>
      </Ringed>
      <View style={{ maxWidth: pt(TV_START_SIZE.plateName) }}>
        <Text numberOfLines={1} style={{ fontSize: pt(TV_TYPE.label), fontWeight: on ? "semibold" : "medium", color: on ? theme.ink : theme.ink2 }}>
          {tile.name}
        </Text>
      </View>
    </View>
  );
}

/** An open tab: its favicon, its title and its site, in a card. */
export function TabCard({ tile, on, onPress, columns = 5, height = TV_START_SIZE.tab }: { tile: TvTile; on: boolean; onPress: () => void; columns?: number; height?: number }): React.ReactElement {
  const theme = useTheme();
  const pt = usePt();
  const radius = pt(RADIUS.item);
  return (
    <Ringed on={on} label={tile.name} radius={radius} onPress={onPress}>
      <View
        style={{
          width: pt(tileWidth(columns, TV_START_SIZE.gap)),
          height: pt(height),
          flexDirection: "row",
          alignItems: "center",
          gap: pt(TV_SPACE.sm),
          paddingHorizontal: pt(TV_SPACE.md),
          borderRadius: radius,
          backgroundColor: on ? theme.pageHover : theme.card,
          borderWidth: 1,
          borderColor: theme.pageLine,
        }}
      >
        {tile.id === "new" ? (
          <Icon name="plus" size={pt(TV_START_SIZE.tabMark)} color={theme.ink2} />
        ) : (
          <Favicon {...(tile.favicon ? { favicon: tile.favicon } : {})} size={pt(TV_START_SIZE.tabMark)} />
        )}
        <View style={{ flex: 1 }}>
          <Text numberOfLines={1} style={{ fontSize: pt(TV_TYPE.label), fontWeight: "semibold", color: theme.ink }}>
            {tile.name}
          </Text>
          {tile.detail ? (
            <Text numberOfLines={1} style={{ fontSize: pt(TV_TYPE.hint), fontWeight: "medium", color: theme.mute }}>
              {tile.detail}
            </Text>
          ) : null}
        </View>
      </View>
    </Ringed>
  );
}
