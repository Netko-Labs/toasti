/**
 * The Spaces track at the sidebar's foot (the SpacesWays board, "Track"):
 * your Spaces as bare icons in one pill. The one showing stands raised,
 * filled in its colour. The rest use coloured outlines. The pointer or the
 * keyboard on one names it in a tip above, with its key (⌃1–9), so nothing
 * moves under the pointer. Those that don't fit go behind a `+N` that opens
 * All Spaces; when all fit, a + makes a new one. A press switches; a long
 * press or a right click opens All Spaces (`SpaceOverlays.tsx`). After a
 * thin line, the agents' Spaces, each a robot in Blueberry, folded into one
 * past two; while an agent works, its icon wears a soft ring (no sound, no
 * banner; `WorkingSpaces` in `Agents.tsx`). A Space where a tab plays sound
 * shows a speaker. A tab dragged onto an icon moves there (`drag.ts`).
 */
import { Text, View } from "@mirinjs/metal";
import { useContext, useEffect, useRef, useState } from "react";
import { type Platform, spaceKeyLabel } from "../platform.ts";
import type { Action, BrowserState, Space } from "../state/types.ts";
import { RADIUS, SHADOW, SPACE, TYPE, useTheme } from "../theme.ts";
import { WorkingSpaces } from "./Agents.tsx";
import type { Geometry } from "./drag.ts";
import { Icon } from "./icons.tsx";
import { Keycaps, SpaceMark } from "./parts.tsx";
import { spaceMarkColor, spaceSelection } from "./space-colors.ts";
import { TRACK_ICON, TRACK_INSET, TRACK_MORE, trackFit } from "./sidebar-fit.ts";

type Dispatch = (action: Action) => void;

/** How long a press on a Space's icon is held to open All Spaces, ms. */
const LONG_PRESS = 500;
/** Agents' Spaces shown as their own icons; more fold into one. */
const AGENT_ICONS = 2;
/** The thin line before the agents': 1 px and 4 px either side. */
const LINE = 1 + 2 * SPACE.xs;

export function SpacesRow({
  state,
  dispatch,
  geometry,
  platform,
}: {
  state: BrowserState;
  dispatch: Dispatch;
  geometry: Geometry;
  platform: Platform;
}): React.ReactElement {
  const theme = useTheme();
  const [hovered, setHovered] = useState<string | null>(null);
  const working = useContext(WorkingSpaces);
  const yours = state.spaces.filter((space) => !space.agent);
  const agents = state.spaces.filter((space) => space.agent);
  const folded = agents.length > AGENT_ICONS;
  const hover = (id: string) => (on: boolean) => setHovered((was) => (on ? id : was === id ? null : was));
  // The track's room, once laid out: until then, the sidebar's less its padding and the Library button.
  const [width, setWidth] = useState(250 - 2 * 10 - SPACE.sm - 32);
  const agentsWidth = agents.length === 0 ? 0 : LINE + (folded ? 1 : agents.length) * TRACK_ICON;
  const fit = trackFit(yours, state.space, width, agentsWidth);
  const over = state.drag?.over;
  return (
    <View
      onContextMenu={() => dispatch({ type: "openSpaces" })}
      onLayout={(bounds) => setWidth((was) => (Math.abs(was - bounds.width) < 1 ? was : bounds.width))}
      style={{ flex: 1, flexDirection: "row", alignItems: "center", minWidth: 0 }}
    >
      <View
        accessibilityRole="tablist"
        accessibilityLabel="Spaces"
        style={{
          flexDirection: "row",
          alignItems: "center",
          height: TRACK_ICON + 2 * TRACK_INSET,
          padding: TRACK_INSET,
          borderRadius: RADIUS.pill,
          backgroundColor: theme.field,
        }}
      >
        {fit.shown.map((space) => (
          <SpaceIcon
            key={space.id}
            space={space}
            on={space.id === state.space}
            named={hovered === space.id}
            keyLabel={keyOf(platform, yours, space)}
            target={over !== null && over !== undefined && "space" in over && over.space === space.id}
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
              width: TRACK_MORE,
              height: TRACK_ICON,
              flexShrink: 0,
              borderRadius: RADIUS.pill,
              alignItems: "center",
              justifyContent: "center",
              hoverBackgroundColor: theme.fieldHover,
            }}
          >
            <Text style={{ fontSize: TYPE.caption, fontWeight: "semibold", color: theme.mute }}>{`+${fit.hidden}`}</Text>
          </View>
        ) : null}
        {agents.length > 0 ? <View style={{ width: 1, height: 16, flexShrink: 0, backgroundColor: theme.line, marginLeft: SPACE.xs, marginRight: SPACE.xs }} /> : null}
        {folded ? (
          <AgentsIcon
            count={agents.length}
            on={agents.some((space) => space.id === state.space)}
            working={agents.some((space) => working.has(space.id))}
            dispatch={dispatch}
          />
        ) : (
          agents.map((space) => (
            <SpaceIcon
              key={space.id}
              space={space}
              on={space.id === state.space}
              named={hovered === space.id}
              keyLabel={null}
              target={false}
              working={working.has(space.id)}
              dispatch={dispatch}
              geometry={geometry}
              onHover={hover(space.id)}
            />
          ))
        )}
        {fit.hidden === 0 ? (
          <View
            accessibilityRole="button"
            accessibilityLabel="New Space"
            onPress={() => dispatch({ type: "newSpace", tabs: [] })}
            style={{
              width: TRACK_ICON,
              height: TRACK_ICON,
              flexShrink: 0,
              borderRadius: TRACK_ICON / 2,
              alignItems: "center",
              justifyContent: "center",
              hoverBackgroundColor: theme.fieldHover,
            }}
          >
            <Icon name="plus" size={15} color={theme.mute} weight="bold" />
          </View>
        ) : null}
      </View>
    </View>
  );
}

/** ⌃1–9 open your first nine Spaces, in order. */
function keyOf(platform: Platform, yours: readonly Space[], space: Space): string | null {
  const index = yours.indexOf(space);
  return index >= 0 && index < 9 ? spaceKeyLabel(platform, index + 1) : null;
}

function SpaceIcon({
  space,
  on,
  named,
  keyLabel,
  target,
  working = false,
  dispatch,
  geometry,
  onHover,
}: {
  space: Space;
  /** The Space showing: raised, its icon filled in its colour. */
  on: boolean;
  /** The pointer or the keyboard is on it: its name and key in a tip above it. */
  named: boolean;
  keyLabel: string | null;
  /** A dragged tab is over it. */
  target: boolean;
  /** Its agent is at work: the soft ring. */
  working?: boolean;
  dispatch: Dispatch;
  geometry: Geometry;
  onHover: (hovered: boolean) => void;
}): React.ReactElement {
  const theme = useTheme();
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const longPressed = useRef(false);
  useEffect(
    () => () => {
      geometry.spaces.delete(space.id);
      if (timer.current) clearTimeout(timer.current);
    },
    [geometry, space.id],
  );
  // A tab in it plays sound (and isn't muted): a speaker by the icon, so sound is never from nowhere.
  const playing = playsSound(space);
  const preview = named || target;
  const fill = on ? spaceSelection(theme) : preview ? theme.panelHover : working ? "#5149B838" : undefined;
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
        width: TRACK_ICON,
        height: TRACK_ICON,
        flexShrink: 0,
        borderRadius: TRACK_ICON / 2,
        alignItems: "center",
        justifyContent: "center",
        // A dragged tab over it: the focus colour's ring.
        borderWidth: target ? 2 : on ? 1 : 0,
        borderColor: target ? theme.focus : theme.line,
        backgroundColor: fill,
        shadow: on ? SHADOW.lift : undefined,
      }}
    >
      <SpaceMark space={space} size={17} on={on} ground={fill ?? theme.field} />
      {playing ? (
        <View style={{ position: "absolute", top: -2, right: -2 }}>
          <Icon name="sound" size={11} color={on ? theme.activeInk : theme.accentInk} weight="fill" />
        </View>
      ) : null}
      {named ? <Tip text={space.name} keyLabel={keyLabel} /> : null}
    </View>
  );
}

/** A Space's name and key over its icon, while the pointer or the keyboard is on it. */
function Tip({ text, keyLabel }: { text: string; keyLabel: string | null }): React.ReactElement {
  const theme = useTheme();
  return (
    <View
      style={{
        position: "absolute",
        bottom: TRACK_ICON + TRACK_INSET + SPACE.sm,
        left: -SPACE.xs,
        height: 28,
        flexDirection: "row",
        alignItems: "center",
        gap: 7,
        paddingLeft: 11,
        paddingRight: keyLabel ? 6 : 11,
        borderRadius: 14,
        borderWidth: 1,
        borderColor: theme.popLine,
        backgroundColor: theme.panel,
        shadow: SHADOW.pop,
      }}
    >
      <Text numberOfLines={1} style={{ fontSize: TYPE.caption, fontWeight: "semibold", color: theme.ink }}>
        {text}
      </Text>
      {keyLabel ? <Keycaps label={keyLabel} /> : null}
    </View>
  );
}

/** A tab in it plays sound and isn't muted. */
function playsSound(space: Space): boolean {
  return space.tabs.some((tab) => tab.audible && !tab.muted);
}

/** Three agents or more: one robot that opens All Spaces, with their count. */
function AgentsIcon({ count, on, working, dispatch }: { count: number; on: boolean; working: boolean; dispatch: Dispatch }): React.ReactElement {
  const theme = useTheme();
  const fill = on ? spaceSelection(theme) : undefined;
  return (
    <View
      accessibilityRole="button"
      accessibilityLabel={`${count} agent Spaces${working ? ", one working" : ""}`}
      onPress={() => dispatch({ type: "openSpaces" })}
      style={{
        width: TRACK_ICON,
        height: TRACK_ICON,
        flexShrink: 0,
        borderRadius: TRACK_ICON / 2,
        alignItems: "center",
        justifyContent: "center",
        borderWidth: on ? 1 : 0,
        borderColor: theme.line,
        backgroundColor: fill ?? (working ? "#5149B838" : undefined),
        hoverBackgroundColor: on ? undefined : theme.fieldHover,
        shadow: on ? SHADOW.lift : undefined,
      }}
    >
      <Icon name="robot" size={17} color={spaceMarkColor(theme, { agent: true, color: theme.agent }, fill ?? theme.field)} weight={on ? "fill" : "regular"} />
      <View style={{ position: "absolute", top: -2, right: -4, minWidth: 14, height: 14, paddingHorizontal: 3, borderRadius: 7, alignItems: "center", justifyContent: "center", backgroundColor: theme.agent }}>
        <Text style={{ fontSize: 9, fontWeight: "bold", color: "#FFFFFF" }}>{`${count}`}</Text>
      </View>
    </View>
  );
}
