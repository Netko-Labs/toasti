/**
 * The footer holds the Space switcher and the current Space's menu.
 * Press an outline to switch or the filled Space to open its menu.
 * Hold or right-click for All Spaces. Hover and focus show the full
 * name and shortcut. Dropping a tab on an icon moves it there.
 */
import { Text, View } from "@mirinjs/metal";
import { useContext, useEffect, useRef, useState } from "react";
import { type Platform, spaceKeyLabel } from "../platform.ts";
import type { Action, BrowserState, Space } from "../state/types.ts";
import { RADIUS, SHADOW, SPACE, ThemeContext, TYPE, useTheme } from "../theme.ts";
import { WorkingSpaces } from "./Agents.tsx";
import type { Geometry } from "./drag.ts";
import { Icon } from "./icons.tsx";
import { LauncherTheme } from "./launcher.ts";
import { Keycaps, SpaceMark } from "./parts.tsx";
import { spaceMarkColor } from "./space-colors.ts";
import { TRACK_ICON, TRACK_INSET, TRACK_MENU, TRACK_MORE, trackFit } from "./sidebar-fit.ts";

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
  const hover = (id: string) => (on: boolean) => setHovered((was) => (on ? id : was === id ? null : was));
  // The track's room, once laid out: until then, the sidebar's less its padding and the Library button.
  const [width, setWidth] = useState(250 - 2 * 10 - SPACE.xs - 32);
  // On a narrow track the second agent would crowd out the active Space's menu.
  // Always keep a selected agent out of the group so its menu can open.
  const agentLimit = width < 2 * TRACK_INSET + LINE + 2 * TRACK_ICON + TRACK_MENU + TRACK_MORE ? 1 : AGENT_ICONS;
  const visibleAgents = agents.length > agentLimit ? agents.filter((space) => space.id === state.space) : agents;
  const folded = agents.length - visibleAgents.length;
  const track = useRef({ x: 0, y: 0 });
  const agentSlots = visibleAgents.length + (folded ? 1 : 0);
  const agentsWidth = agentSlots ? LINE + agentSlots * TRACK_ICON : 0;
  const fit = trackFit(yours, state.space, width, agentsWidth);
  const menu = {
    width: fit.currentWidth,
    open: () => dispatch({ type: "openMenu", menu: "spaceMenu", x: track.current.x, y: track.current.y - SPACE.xs }),
  };
  const over = state.drag?.over;
  const icon = (space: Space) => (
    <SpaceIcon
      key={space.id}
      space={space}
      menu={space.id === state.space ? menu : null}
      tip={hovered === space.id && !state.overlay ? (
        <Tip text={space.name} keyLabel={keyOf(platform, yours, space)} right={state.prefs.sidebarSide === "right"} />
      ) : null}
      target={!space.agent && !!over && "space" in over && over.space === space.id}
      working={working.has(space.id)}
      dispatch={dispatch}
      geometry={geometry}
      onHover={hover(space.id)}
    />
  );
  return (
    <View
      onContextMenu={() => dispatch({ type: "openSpaces" })}
      onLayout={(bounds) => setWidth((was) => (Math.abs(was - bounds.width) < 1 ? was : bounds.width))}
      style={{ flex: 1, flexDirection: "row", alignItems: "center", minWidth: 0 }}
    >
      <View
        accessibilityRole="tablist"
        accessibilityLabel="Spaces"
        onLayout={(bounds) => { track.current = bounds; }}
        style={{
          flexDirection: "row",
          alignItems: "center",
          height: TRACK_ICON + 2 * TRACK_INSET,
          padding: TRACK_INSET,
          borderRadius: RADIUS.pill,
          backgroundColor: theme.field,
        }}
      >
        {fit.shown.map(icon)}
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
        {visibleAgents.map(icon)}
        {folded > 0 ? (
          <AgentsIcon
            count={folded}
            working={agents.some((space) => space.id !== state.space && working.has(space.id))}
            dispatch={dispatch}
          />
        ) : null}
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
  menu,
  tip,
  target,
  working = false,
  dispatch,
  geometry,
  onHover,
}: {
  space: Space;
  /** Only the selected Space has a menu and gets extra room. */
  menu: { width: number; open: () => void } | null;
  /** The name and shortcut while the pointer or keyboard is on the Space. */
  tip: React.ReactElement | null;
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
  const on = menu !== null;
  const showName = menu && menu.width > TRACK_MENU;
  const compact = showName && menu.width < 90;
  const playing = playsSound(space);
  const label = space.agent ? `Agent Space ${space.name}${working ? ", working" : ""}` : `Space ${space.name}`;
  const preview = tip !== null || target;
  const fill = on ? theme.activeSpace : preview ? theme.fieldHover : working ? `${theme.agent}38` : undefined;
  return (
    <View
      accessibilityRole="tab"
      accessibilityLabel={`${label}${on ? ", menu" : ""}${playing ? ", playing sound" : ""}`}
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
        else if (menu) menu.open();
        else dispatch({ type: "switchSpace", space: space.id });
      }}
      style={{
        width: menu?.width ?? TRACK_ICON,
        height: TRACK_ICON,
        flexShrink: 0,
        flexDirection: "row",
        gap: compact ? 2 : 3,
        paddingHorizontal: compact ? 3 : on ? 6 : 0,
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
      {showName ? (
        <View style={{ flex: 1, minWidth: 0, alignItems: "center" }}>
          <Text numberOfLines={1} style={{ fontSize: TYPE.caption, fontWeight: "semibold", color: theme.activeInk, textAlign: "center" }}>
            {space.name}
          </Text>
        </View>
      ) : null}
      {on ? <Icon name="up" size={10} color={theme.activeInk} weight="bold" /> : null}
      {playing ? (
        <View style={{ position: "absolute", top: -2, right: -2 }}>
          <Icon name="sound" size={11} color={on ? theme.activeInk : theme.accentInk} weight="fill" />
        </View>
      ) : null}
      {tip}
    </View>
  );
}

/** A Space's name and key over its icon, while the pointer or the keyboard is on it. */
function Tip({ text, keyLabel, right }: { text: string; keyLabel: string | null; right: boolean }): React.ReactElement {
  const theme = useContext(LauncherTheme);
  return (
    <View
      style={{
        position: "absolute",
        bottom: TRACK_ICON + TRACK_INSET + SPACE.sm,
        // Grow into the window, including on a right-hand sidebar.
        ...(right ? { right: -SPACE.xs } : { left: -SPACE.xs }),
        minHeight: 28,
        paddingVertical: SPACE.xs,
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
      <View style={{ maxWidth: 220 }}>
        <Text style={{ fontSize: TYPE.caption, fontWeight: "semibold", color: theme.ink }}>
          {text}
        </Text>
      </View>
      {keyLabel ? <ThemeContext.Provider value={theme}><Keycaps label={keyLabel} /></ThemeContext.Provider> : null}
    </View>
  );
}

/** A tab in it plays sound and isn't muted. */
function playsSound(space: Space): boolean {
  return space.tabs.some((tab) => tab.audible && !tab.muted);
}

/** The remaining agents share a button that opens All Spaces. */
function AgentsIcon({ count, working, dispatch }: { count: number; working: boolean; dispatch: Dispatch }): React.ReactElement {
  const theme = useTheme();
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
        backgroundColor: working ? `${theme.agent}38` : undefined,
        hoverBackgroundColor: theme.fieldHover,
      }}
    >
      <Icon name="robot" size={17} color={spaceMarkColor(theme, { agent: true, color: theme.agent }, theme.field)} />
      <View style={{ position: "absolute", top: -2, right: -4, minWidth: 14, height: 14, paddingHorizontal: 3, borderRadius: 7, alignItems: "center", justifyContent: "center", backgroundColor: theme.agent }}>
        <Text style={{ fontSize: 9, fontWeight: "bold", color: "#FFFFFF" }}>{`${count}`}</Text>
      </View>
    </View>
  );
}
