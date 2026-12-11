/**
 * The Spaces row at the sidebar's foot (the owner's picks,
 * https://claude.ai/artifact/BwJNfbXbchrUGRr8pudnDj): your Spaces as dots,
 * the one you are in with its name, the others named while the pointer is
 * on them; a press switches, a long press or a right click opens the full
 * list (`SpaceOverlays.tsx`). After a divider, the agents' Spaces, each a
 * shiso pill, folded into one past two. A tab dragged onto a pill moves
 * there (`drag.ts`). The palette button at the end opens the sidebar's glass.
 */
import { Text, View } from "@mirinjs/metal";
import { useEffect, useRef, useState } from "react";
import { dotColor } from "../palette.ts";
import type { Action, BrowserState, Space } from "../state/types.ts";
import { HEIGHT, RADIUS, SHADOW, SPACE, TYPE, useTheme } from "../theme.ts";
import type { Geometry } from "./drag.ts";
import { IconButton, surfaceIsDark } from "./parts.tsx";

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
  const yours = state.spaces.filter((space) => !space.agent);
  const agents = state.spaces.filter((space) => space.agent);
  const folded = agents.length > AGENT_PILLS;
  const hover = (id: string) => (on: boolean) => setHovered((was) => (on ? id : was === id ? null : was));
  return (
    <View
      onContextMenu={() => dispatch({ type: "openSpaces" })}
      style={{ flexDirection: "row", gap: SPACE.xs, alignItems: "center", padding: SPACE.xs }}
    >
      <View style={{ flex: 1, flexDirection: "row", gap: SPACE.xs, alignItems: "center", overflow: "hidden" }}>
        {yours.map((space) => (
          <Pill
            key={space.id}
            space={space}
            on={space.id === state.space}
            named={space.id === state.space || hovered === space.id}
            target={state.drag?.over !== null && state.drag?.over !== undefined && "space" in state.drag.over && state.drag.over.space === space.id}
            dispatch={dispatch}
            geometry={geometry}
            onHover={hover(space.id)}
          />
        ))}
        {agents.length > 0 ? <View style={{ width: 1, height: 16, backgroundColor: theme.line, marginLeft: 2, marginRight: 2 }} /> : null}
        {folded ? (
          <AgentsPill count={agents.length} on={agents.some((space) => space.id === state.space)} dispatch={dispatch} />
        ) : (
          agents.map((space) => (
            <Pill
              key={space.id}
              space={space}
              on={space.id === state.space}
              named={space.id === state.space || hovered === space.id}
              target={false}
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
  dispatch,
  geometry,
  onHover,
}: {
  space: Space;
  on: boolean;
  named: boolean;
  /** A dragged tab is over it. */
  target: boolean;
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
  return (
    <View
      accessibilityRole="tab"
      accessibilityLabel={space.agent ? `Agent Space ${space.name}` : `Space ${space.name}`}
      accessibilityState={{ selected: on }}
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
        gap: SPACE.xs,
        height: HEIGHT.small,
        paddingHorizontal: SPACE.sm,
        borderRadius: RADIUS.pill,
        flexShrink: on ? 0 : 1,
        borderWidth: target ? 2 : 0,
        borderColor: target ? theme.focus : undefined,
        backgroundColor: on ? theme.active : target ? theme.accentWash : undefined,
        hoverBackgroundColor: on ? undefined : theme.fieldHover,
        shadow: on && !dark ? SHADOW.lift : undefined,
      }}
    >
      <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: dot }} />
      {named ? (
        <Text
          numberOfLines={1}
          style={{
            fontSize: TYPE.caption,
            fontWeight: "semibold",
            color: space.agent ? theme.agentInk : on ? theme.activeInk : theme.mute,
          }}
        >
          {space.name}
        </Text>
      ) : null}
    </View>
  );
}

/** Three agents or more: one pill that opens the list. */
function AgentsPill({ count, on, dispatch }: { count: number; on: boolean; dispatch: Dispatch }): React.ReactElement {
  const theme = useTheme();
  const dark = surfaceIsDark(theme);
  return (
    <View
      accessibilityRole="button"
      accessibilityLabel={`${count} agent Spaces`}
      onPress={() => dispatch({ type: "openSpaces" })}
      style={{
        flexDirection: "row",
        alignItems: "center",
        gap: SPACE.xs,
        height: HEIGHT.small,
        paddingHorizontal: SPACE.sm,
        borderRadius: RADIUS.pill,
        backgroundColor: on ? theme.active : undefined,
        hoverBackgroundColor: on ? undefined : theme.fieldHover,
      }}
    >
      <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: dark ? theme.agentInk : theme.agent }} />
      <Text style={{ fontSize: TYPE.caption, fontWeight: "semibold", color: theme.agentInk }}>{`${count} agents`}</Text>
    </View>
  );
}
