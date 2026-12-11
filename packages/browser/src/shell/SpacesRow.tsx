/**
 * The Spaces row at the sidebar's foot (the owner's picks,
 * https://claude.ai/artifact/BwJNfbXbchrUGRr8pudnDj): your Spaces as dots,
 * the one you are in with its name (cut past 80 px), the others as fixed
 * 28 px tiles named in a tip above them while the pointer or the keyboard
 * is on them, so nothing moves under the pointer; those that don't fit go
 * behind a `+N` that opens the Spaces sheet (the design picks of 2026-12-11,
 * `spaces-row`). A press switches, a long press or a right click opens the
 * full list (`SpaceOverlays.tsx`). After a divider, the agents' Spaces, each a
 * shiso pill, folded into one past two; while an agent works, its pill's
 * dot wears a soft ring (the canvas's working dot: no sound, no banner;
 * `WorkingSpaces` in `Agents.tsx`). A tab dragged onto a pill moves
 * there (`drag.ts`). The palette button at the end opens the sidebar's glass.
 */
import { Text, View } from "@mirinjs/metal";
import { useContext, useEffect, useRef, useState } from "react";
import { dotColor } from "../palette.ts";
import type { Action, BrowserState, Space } from "../state/types.ts";
import { HEIGHT, RADIUS, SHADOW, SPACE, squircle, TYPE, useTheme } from "../theme.ts";
import { WorkingSpaces } from "./Agents.tsx";
import type { Geometry } from "./drag.ts";
import { Icon } from "./icons.tsx";
import { IconButton, surfaceIsDark } from "./parts.tsx";
import { currentPillWidth, SPACE_LABEL_MAX, SPACE_TILE, spacesFit, textWidth } from "./sidebar-fit.ts";

type Dispatch = (action: Action) => void;

/** How long a press on a Space's pill is held to open the list, ms. */
const LONG_PRESS = 500;
/** Agents' Spaces shown as their own pills; more fold into one. */
const AGENT_PILLS = 2;

export function SpacesRow({
  state,
  dispatch,
  geometry,
}: {
  state: BrowserState;
  dispatch: Dispatch;
  geometry: Geometry;
}): React.ReactElement {
  const theme = useTheme();
  const [hovered, setHovered] = useState<string | null>(null);
  const working = useContext(WorkingSpaces);
  const yours = state.spaces.filter((space) => !space.agent);
  const agents = state.spaces.filter((space) => space.agent);
  const folded = agents.length > AGENT_PILLS;
  const hover = (id: string) => (on: boolean) => setHovered((was) => (on ? id : was === id ? null : was));
  // The row's width, once laid out: until then, the sidebar's less its padding and the palette button.
  const [width, setWidth] = useState(250 - 2 * 10 - SPACE.xs - HEIGHT.small);
  const current = yours.find((space) => space.id === state.space);
  const agentsWidth =
    agents.length === 0
      ? 0
      : 1 + 4 + SPACE.xs + (folded ? 2 * SPACE.sm + 8 + SPACE.xs + textWidth(`${agents.length} agents`, 12) : agents.length * (SPACE_TILE + SPACE.xs));
  const fit = spacesFit(
    yours,
    state.space,
    current ? currentPillWidth(current.name, playsSound(current)) : 0,
    width,
    agentsWidth,
  );
  return (
    <View
      onContextMenu={() => dispatch({ type: "openSpaces" })}
      // No side insets of its own: the sidebar's padding is the row's, and the Spaces get the room.
      style={{ flexDirection: "row", gap: SPACE.xs, alignItems: "center", paddingVertical: SPACE.xs }}
    >
      <View
        onLayout={(bounds) => setWidth((was) => (Math.abs(was - bounds.width) < 1 ? was : bounds.width))}
        style={{ flex: 1, flexDirection: "row", gap: SPACE.xs, alignItems: "center" }}
      >
        {fit.shown.map((space) => (
          <Pill
            key={space.id}
            space={space}
            on={space.id === state.space}
            named={hovered === space.id}
            target={state.drag?.over !== null && state.drag?.over !== undefined && "space" in state.drag.over && state.drag.over.space === space.id}
            dispatch={dispatch}
            geometry={geometry}
            onHover={hover(space.id)}
          />
        ))}
        {fit.hidden > 0 ? (
          <View
            accessibilityRole="button"
            accessibilityLabel={`${fit.hidden} more Spaces`}
            onPress={() => dispatch({ type: "openSpaces" })}
            style={{
              width: SPACE_TILE,
              height: SPACE_TILE,
              borderRadius: RADIUS.pill,
              alignItems: "center",
              justifyContent: "center",
              backgroundColor: theme.field,
              hoverBackgroundColor: theme.fieldHover,
            }}
          >
            <Text style={{ fontSize: TYPE.caption, fontWeight: "semibold", color: theme.mute }}>{`+${fit.hidden}`}</Text>
          </View>
        ) : null}
        {agents.length > 0 ? <View style={{ width: 1, height: 16, flexShrink: 0, backgroundColor: theme.line, marginLeft: 2, marginRight: 2 }} /> : null}
        {folded ? (
          <AgentsPill
            count={agents.length}
            on={agents.some((space) => space.id === state.space)}
            working={agents.some((space) => working.has(space.id))}
            dispatch={dispatch}
          />
        ) : (
          agents.map((space) => (
            <Pill
              key={space.id}
              space={space}
              on={space.id === state.space}
              named={hovered === space.id}
              target={false}
              working={working.has(space.id)}
              dispatch={dispatch}
              geometry={geometry}
              onHover={hover(space.id)}
            />
          ))
        )}
      </View>
      <IconButton
        icon="palette"
        label="Sidebar colour and glass"
        on={state.customize}
        onPress={() => dispatch({ type: "customize", open: !state.customize })}
      />
    </View>
  );
}

function Pill({
  space,
  on,
  named,
  target,
  working = false,
  dispatch,
  geometry,
  onHover,
}: {
  space: Space;
  /** The current Space: its name beside its dot. */
  on: boolean;
  /** The pointer or the keyboard is on it: its name in a tip above it (not for the current one). */
  named: boolean;
  /** A dragged tab is over it. */
  target: boolean;
  /** Its agent is at work: the working dot. */
  working?: boolean;
  dispatch: Dispatch;
  geometry: Geometry;
  onHover: (hovered: boolean) => void;
}): React.ReactElement {
  const theme = useTheme();
  const dark = surfaceIsDark(theme);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const longPressed = useRef(false);
  useEffect(
    () => () => {
      geometry.spaces.delete(space.id);
      if (timer.current) clearTimeout(timer.current);
    },
    [geometry, space.id],
  );
  const dot = space.agent ? (dark ? theme.agentInk : theme.agent) : dotColor(space.color, dark);
  // A tab in it plays sound (and isn't muted): a speaker on the tile, so sound is never from nowhere.
  const playing = playsSound(space);
  const nameColor = space.agent ? theme.agentInk : on ? theme.activeInk : theme.mute;
  // A dragged tab over it, or high contrast's outline on the current one (`activeRing`).
  const ring = target ? theme.focus : on ? theme.activeRing : undefined;
  const speaker = (
    <View
      style={{
        width: 14,
        height: 14,
        borderRadius: squircle(14),
        alignItems: "center",
        justifyContent: "center",
        backgroundColor: theme.cue,
      }}
    >
      <Icon name="sound" size={10} color={theme.accentInk} />
    </View>
  );
  return (
    <View
      accessibilityRole="tab"
      accessibilityLabel={`${space.agent ? `Agent Space ${space.name}${working ? ", working" : ""}` : `Space ${space.name}`}${playing ? ", playing sound" : ""}`}
      accessibilityState={{ selected: on }}
      focusable
      onFocusChange={(info) => onHover(info.focused && info.visible)}
      onLayout={(bounds) => geometry.spaces.set(space.id, bounds)}
      onHoverChange={onHover}
      onPointer={(event) => {
        if (event.phase === "down") {
          longPressed.current = false;
          timer.current = setTimeout(() => {
            longPressed.current = true;
            dispatch({ type: "openSpaces" });
          }, LONG_PRESS);
        } else if (event.phase === "up" && timer.current) {
          clearTimeout(timer.current);
          timer.current = null;
        }
      }}
      onPress={() => {
        if (longPressed.current) longPressed.current = false;
        else dispatch({ type: "switchSpace", space: space.id });
      }}
      style={{
        flexDirection: "row",
        alignItems: "center",
        justifyContent: "center",
        gap: SPACE.xs,
        height: HEIGHT.small,
        ...(on ? { paddingHorizontal: SPACE.sm - (ring ? 2 : 0) } : { width: SPACE_TILE }),
        flexShrink: 0,
        borderRadius: RADIUS.pill,
        borderWidth: ring ? 2 : 0,
        borderColor: ring,
        backgroundColor: on ? theme.active : target ? theme.accentWash : undefined,
        hoverBackgroundColor: on ? undefined : theme.fieldHover,
        shadow: on && !dark ? SHADOW.lift : undefined,
      }}
    >
      <Dot color={dot} working={working} />
      {on ? (
        <View style={{ maxWidth: SPACE_LABEL_MAX }}>
          <Text numberOfLines={1} style={{ fontSize: TYPE.caption, fontWeight: "semibold", color: nameColor }}>
            {space.name}
          </Text>
        </View>
      ) : null}
      {playing && on ? speaker : null}
      {playing && !on ? <View style={{ position: "absolute", top: -3, right: -3 }}>{speaker}</View> : null}
      {named && !on ? <Tip text={space.name} /> : null}
    </View>
  );
}

/** A Space's name over its tile, while the pointer or the keyboard is on it: in the ink's colour, words in the ground's. */
function Tip({ text }: { text: string }): React.ReactElement {
  const theme = useTheme();
  return (
    <View
      style={{
        position: "absolute",
        bottom: HEIGHT.small + SPACE.xs,
        left: 0,
        height: 22,
        paddingHorizontal: SPACE.sm,
        borderRadius: RADIUS.chip,
        justifyContent: "center",
        backgroundColor: theme.ink,
        shadow: SHADOW.lift,
      }}
    >
      <Text numberOfLines={1} style={{ fontSize: TYPE.caption, fontWeight: "semibold", color: theme.toolbar }}>
        {text}
      </Text>
    </View>
  );
}

/** A tab in it plays sound and isn't muted. */
function playsSound(space: Space): boolean {
  return space.tabs.some((tab) => tab.audible && !tab.muted);
}

/** Three agents or more: one pill that opens the list. */
function AgentsPill({ count, on, working, dispatch }: { count: number; on: boolean; working: boolean; dispatch: Dispatch }): React.ReactElement {
  const theme = useTheme();
  const dark = surfaceIsDark(theme);
  return (
    <View
      accessibilityRole="button"
      accessibilityLabel={`${count} agent Spaces${working ? ", one working" : ""}`}
      onPress={() => dispatch({ type: "openSpaces" })}
      style={{
        flexDirection: "row",
        alignItems: "center",
        gap: SPACE.xs,
        height: HEIGHT.small,
        paddingHorizontal: SPACE.sm,
        borderRadius: RADIUS.pill,
        borderWidth: on && theme.activeRing ? 2 : 0,
        borderColor: on ? theme.activeRing : undefined,
        backgroundColor: on ? theme.active : undefined,
        hoverBackgroundColor: on ? undefined : theme.fieldHover,
      }}
    >
      <Dot color={dark ? theme.agentInk : theme.agent} working={working} />
      <Text style={{ fontSize: TYPE.caption, fontWeight: "semibold", color: theme.agentInk }}>{`${count} agents`}</Text>
    </View>
  );
}

/**
 * A Space's 8 px dot; working, with the canvas's 3 px ring of the agent colour at 22% around it.
 * On glass under light words it sits on a 2 px graphite rim (`cue`): the glass can come out as
 * light as the dot, and the rim keeps it 3:1 or better.
 */
function Dot({ color, working }: { color: string; working: boolean }): React.ReactElement {
  const theme = useTheme();
  const rim = surfaceIsDark(theme) && theme.cue.length === 7;
  return (
    <View style={{ width: 8, height: 8 }}>
      {working ? <View style={{ position: "absolute", top: -3, left: -3, width: 14, height: 14, borderRadius: 7, backgroundColor: "#6E56CF38" }} /> : null}
      {rim && !working ? <View style={{ position: "absolute", top: -2, left: -2, width: 12, height: 12, borderRadius: 6, backgroundColor: theme.cue }} /> : null}
      <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: color }} />
    </View>
  );
}
