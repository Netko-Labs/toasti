/**
 * The sidebar, as the plan's "Browsing" mockup draws it: the window
 * controls' place and the page's buttons, the address, the pins, the
 * Space's tabs, and the Spaces. The window controls are the platform's
 * (`useWindowChrome`): the sidebar keeps their place clear when they sit in
 * it (Dashi, macOS) and draws nothing of its own for them. Its empty places
 * move the window, as a title bar's would.
 *
 * It stands beside the page (pinned), or, hidden, floats out over the page
 * from the window's left edge (`floating`): inset, rounded, on its own
 * pane of the sidebar's glass (`look`, the tint over it), until the pointer leaves it and its inset (the shell's wrapper hears that). The button left of Back (and ❖S) hides it and
 * pins it back. Either way it fills the shell's sliding layer (`slide.ts`).
 * Where the controls sit in it, its first row is centred on their line and
 * its content starts where they do (`lights.ts`). The address is a button:
 * it opens the command bar on the tab's address (`CommandBar.tsx`).
 */
import { Text, useWindowChrome, View, type ViewStyle } from "@mirinjs/metal";
import { useState } from "react";
import { type GlassLook, luminance } from "../glass.ts";
import { dotColor } from "../palette.ts";
import { type Platform, shortcutLabel } from "../platform.ts";
import { showAddress } from "../state/address.ts";
import { activeTab, currentSpace } from "../state/reduce.ts";
import type { Action, BrowserState, Space, Tab } from "../state/types.ts";
import { HEIGHT, RADIUS, SHADOW, SPACE, TYPE, type Theme, useTheme } from "../theme.ts";
import { Icon } from "./icons.tsx";
import { ROW, sidebarFrame } from "./lights.ts";
import { Favicon, GlassTint, IconButton } from "./parts.tsx";

export { FLOAT_INSET } from "./lights.ts";
export const SIDEBAR_WIDTH = 250;

type Dispatch = (action: Action) => void;

export function Sidebar({
  state,
  dispatch,
  platform,
  look,
  floating = false,
}: {
  state: BrowserState;
  dispatch: Dispatch;
  platform: Platform;
  /** The sidebar's glass (`glassLook`): the floating sidebar wears it on its own pane. */
  look: GlassLook;
  floating?: boolean;
}): React.ReactElement {
  const theme = useTheme();
  const space = currentSpace(state);
  const chrome = useWindowChrome();
  const controls = chrome.titleBar === "unified" ? chrome.controls : null;
  const frame = sidebarFrame(controls, floating);
  const base: ViewStyle = {
    width: SIDEBAR_WIDTH,
    paddingTop: frame.padTop,
    paddingBottom: SPACE.md,
    paddingHorizontal: frame.padX,
    gap: SPACE.sm,
  };
  const float: ViewStyle = {
    position: "absolute",
    left: frame.left,
    top: frame.top,
    bottom: frame.left,
    borderRadius: RADIUS.card,
    borderWidth: 1,
    borderColor: theme.popLine,
    backgroundColor: theme.toolbar,
    shadow: SHADOW.pop,
  };
  return (
    // The sidebar is the window's title bar: its empty places move the window
    // (double-click zooms it), and its buttons, tabs and fields keep their clicks.
    <View
      dragRegion
      accessibilityLabel={floating ? "Sidebar" : undefined}
      material={floating ? look.material : undefined}
      materialTint={floating ? look.materialTint : undefined}
      style={floating ? { ...base, ...float } : { ...base, flex: 1 }}
    >
      {floating ? <GlassTint color={look.tint} radius={11} /> : null}
      <TopRow tab={activeTab(state)} dispatch={dispatch} start={frame.left + frame.padX} pinned={!floating} />
      <Address state={state} dispatch={dispatch} />
      <Pins state={state} dispatch={dispatch} />
      <View style={{ flex: 1, gap: SPACE.xs, overflow: "scroll" }}>
        <View style={{ height: 24, justifyContent: "flex-end", paddingLeft: SPACE.sm, paddingBottom: SPACE.xs }}>
          <Text style={{ fontSize: TYPE.caption, fontWeight: "semibold", color: theme.mute }}>Today</Text>
        </View>
        {space.tabs.map((tab) => (
          <TabRow key={tab.id} tab={tab} active={tab.id === space.active} dispatch={dispatch} />
        ))}
        <NewTab dispatch={dispatch} platform={platform} />
      </View>
      <Spaces state={state} dispatch={dispatch} />
    </View>
  );
}

function TopRow({
  tab,
  dispatch,
  start,
  pinned,
}: {
  tab: Tab | null;
  dispatch: Dispatch;
  /** Where the row starts in the window (the sidebar's left and its padding). */
  start: number;
  pinned: boolean;
}): React.ReactElement {
  const chrome = useWindowChrome();
  // Window pixels the controls take, less where the row starts.
  const controls = chrome.titleBar === "unified" && chrome.controls ? chrome.controls : null;
  const reserve = controls ? Math.max(0, controls.x + controls.width - start + 8) : 0;
  return (
    <View style={{ flexDirection: "row", alignItems: "center", height: ROW, paddingLeft: 2 }}>
      <View style={{ width: reserve }} />
      <View style={{ flexDirection: "row", gap: SPACE.xs, marginLeft: "auto" }}>
        <IconButton
          icon="sidebar"
          label={pinned ? "Hide sidebar" : "Pin sidebar"}
          on={!pinned}
          onPress={() => dispatch({ type: "toggleSidebar" })}
        />
        <IconButton icon="back" label="Back" enabled={tab?.canGoBack ?? false} onPress={() => dispatch({ type: "back" })} />
        <IconButton
          icon="forward"
          label="Forward"
          enabled={tab?.canGoForward ?? false}
          onPress={() => dispatch({ type: "forward" })}
        />
        {tab?.loading ? (
          <IconButton icon="close" label="Stop" onPress={() => dispatch({ type: "stop" })} />
        ) : (
          <IconButton icon="reload" label="Reload" enabled={tab !== null} onPress={() => dispatch({ type: "reload" })} />
        )}
      </View>
    </View>
  );
}

function Address({ state, dispatch }: { state: BrowserState; dispatch: Dispatch }): React.ReactElement {
  const theme = useTheme();
  const tab = activeTab(state);
  const shown = tab ? showAddress(tab.url) : null;
  return (
    <View
      accessibilityRole="button"
      accessibilityLabel={tab ? `Address: ${tab.url}` : "Search or type an address"}
      onPress={() => dispatch({ type: "openCommand", newTab: false, address: true })}
      style={{
        flexDirection: "row",
        alignItems: "center",
        gap: SPACE.sm,
        height: HEIGHT.row,
        paddingHorizontal: SPACE.md,
        borderRadius: RADIUS.control,
        backgroundColor: theme.field,
        hoverBackgroundColor: theme.fieldHover,
      }}
    >
      <Icon name={shown?.secure ? "lock" : "search"} size={13} color={theme.mute} />
      {shown ? (
        <View style={{ flex: 1, flexDirection: "row", overflow: "hidden" }}>
          <Text numberOfLines={1} style={{ fontSize: TYPE.row, color: theme.ink }}>
            {shown.host}
          </Text>
          <Text numberOfLines={1} style={{ fontSize: TYPE.row, color: theme.mute }}>
            {shown.rest}
          </Text>
        </View>
      ) : (
        <Text style={{ fontSize: TYPE.row, color: theme.mute }}>Search or type an address</Text>
      )}
    </View>
  );
}

function Pins({ state, dispatch }: { state: BrowserState; dispatch: Dispatch }): React.ReactElement {
  const theme = useTheme();
  return (
    <View style={{ flexDirection: "row", gap: SPACE.sm }}>
      {state.pins.map((pin) => (
        <View
          key={pin.id}
          accessibilityRole="button"
          accessibilityLabel={pin.title}
          onPress={() => dispatch({ type: "openPin", pin: pin.id })}
          style={{
            flex: 1,
            height: HEIGHT.row,
            borderRadius: RADIUS.control,
            backgroundColor: theme.field,
            hoverBackgroundColor: theme.fieldHover,
            alignItems: "center",
            justifyContent: "center",
          }}
        >
          <Favicon favicon={pin.favicon} />
        </View>
      ))}
    </View>
  );
}

function TabRow({ tab, active, dispatch }: { tab: Tab; active: boolean; dispatch: Dispatch }): React.ReactElement {
  const theme = useTheme();
  return (
    <View
      accessibilityRole="tab"
      accessibilityLabel={tab.title}
      accessibilityState={{ selected: active }}
      onPress={() => dispatch({ type: "activate", tab: tab.id })}
      style={{
        flexDirection: "row",
        alignItems: "center",
        gap: SPACE.sm,
        height: HEIGHT.row,
        paddingLeft: SPACE.sm,
        paddingRight: SPACE.xs,
        borderRadius: RADIUS.control,
        backgroundColor: active ? theme.active : undefined,
        hoverBackgroundColor: active ? undefined : theme.fieldHover,
        shadow: active && !surfaceIsDark(theme) ? SHADOW.lift : undefined,
      }}
    >
      <Favicon favicon={tab.favicon} />
      <View style={{ flex: 1 }}>
        <Text numberOfLines={1} style={{ fontSize: TYPE.row, color: active ? theme.activeInk : theme.ink }}>
          {tab.title}
        </Text>
      </View>
      {active ? (
        <IconButton icon="close" label={`Close ${tab.title}`} size={22} onPress={() => dispatch({ type: "close", tab: tab.id })} />
      ) : null}
    </View>
  );
}

function NewTab({ dispatch, platform }: { dispatch: Dispatch; platform: Platform }): React.ReactElement {
  const theme = useTheme();
  return (
    <View
      accessibilityRole="button"
      accessibilityLabel="New tab"
      onPress={() => dispatch({ type: "openCommand", newTab: true })}
      style={{
        flexDirection: "row",
        alignItems: "center",
        gap: SPACE.sm,
        height: HEIGHT.row,
        paddingHorizontal: SPACE.sm,
        borderRadius: RADIUS.control,
        hoverBackgroundColor: theme.fieldHover,
      }}
    >
      <Icon name="plus" size={14} color={theme.mute} />
      <View style={{ flex: 1 }}>
        <Text style={{ fontSize: TYPE.row, color: theme.mute }}>New tab</Text>
      </View>
      <Text style={{ fontSize: TYPE.caption, color: theme.mute }}>{shortcutLabel(platform, "T")}</Text>
    </View>
  );
}

/** Whether the sidebar's surface is dark (its words light): no lift shadow there, and night-twin dots. */
function surfaceIsDark(theme: Theme): boolean {
  return luminance(theme.ink) > 0.5;
}

/**
 * The Spaces row: the Space you are in shows its name, the others their
 * dot, named while the pointer is on them.
 */
function Spaces({ state, dispatch }: { state: BrowserState; dispatch: Dispatch }): React.ReactElement {
  const theme = useTheme();
  const dark = surfaceIsDark(theme);
  const [hovered, setHovered] = useState<string | null>(null);
  return (
    <View style={{ flexDirection: "row", gap: SPACE.xs, alignItems: "center", padding: SPACE.xs }}>
      {state.spaces.map((space) => {
        const on = space.id === state.space;
        const named = on || hovered === space.id;
        return (
          <View
            key={space.id}
            accessibilityRole="tab"
            accessibilityLabel={`Space ${space.name}`}
            accessibilityState={{ selected: on }}
            onPress={() => dispatch({ type: "switchSpace", space: space.id })}
            onHoverChange={(hover) => setHovered((was) => (hover ? space.id : was === space.id ? null : was))}
            style={{
              flexDirection: "row",
              alignItems: "center",
              gap: SPACE.xs,
              height: HEIGHT.small,
              paddingHorizontal: SPACE.sm,
              borderRadius: RADIUS.pill,
              backgroundColor: on ? theme.active : undefined,
              hoverBackgroundColor: on ? undefined : theme.fieldHover,
              shadow: on && !dark ? SHADOW.lift : undefined,
            }}
          >
            <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: dotColor(space.color, dark) }} />
            {named ? (
              <Text style={{ fontSize: TYPE.caption, fontWeight: "semibold", color: on ? theme.activeInk : theme.mute }}>
                {space.name}
              </Text>
            ) : null}
          </View>
        );
      })}
      <View style={{ marginLeft: "auto" }}>
        <IconButton
          icon="palette"
          label="Sidebar colour and glass"
          on={state.customize}
          onPress={() => dispatch({ type: "customize", open: !state.customize })}
        />
      </View>
    </View>
  );
}
