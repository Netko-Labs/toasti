/**
 * The sidebar, as the plan's "Browsing" mockup draws it: the window
 * controls' place and the page's buttons, the address, the pins, the
 * Space's tabs (`SidebarTabs.tsx`), and the Spaces (`SpacesRow.tsx`); two
 * fingers swiped sideways over it go to the next or previous Space. The window controls are the platform's
 * (`useWindowChrome`): the sidebar keeps their place clear when they sit in
 * it (Dashi, macOS) and draws nothing of its own for them. Its empty places
 * move the window, as a title bar's would.
 *
 * It stands beside the page (pinned), or, hidden, floats out over the page
 * from the window's edge on its side, left or right (`floating`): inset, rounded, on its own
 * pane of the sidebar's glass (`look`, the tint over it), until the pointer leaves it and its inset (the shell's wrapper hears that). The button left of Back (and ❖S) hides it and
 * pins it back. Either way it fills the shell's sliding layer (`slide.ts`).
 * Where the controls sit in it, its first row is centred on their line and
 * its content starts where they do (`lights.ts`). The address is a button:
 * it opens the command bar on the tab's address (`CommandBar.tsx`).
 */
import { Text, useWindowChrome, View, type ViewStyle } from "@mirinjs/metal";
import { useMemo, useRef } from "react";
import type { GlassLook } from "../glass.ts";
import type { Platform } from "../platform.ts";
import { showAddress } from "../state/address.ts";
import { activeTab } from "../state/reduce.ts";
import { favoritePlaying } from "../state/spaces.ts";
import type { Action, BrowserState, Tab } from "../state/types.ts";
import { HEIGHT, RADIUS, SHADOW, SPACE, squircle, TYPE, useTheme } from "../theme.ts";
import { NO_SWIPE, newGeometry, type Swipe, swiped } from "./drag.ts";
import { Icon } from "./icons.tsx";
import { lightsAtEnd, lightsReserve, ROW, sidebarFrame } from "./lights.ts";
import { SidebarNowPlaying } from "./NowPlaying.tsx";
import { Favicon, GlassTint, IconButton } from "./parts.tsx";
import { SpaceTabs } from "./SidebarTabs.tsx";
import { SpacesRow } from "./SpacesRow.tsx";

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
  const chrome = useWindowChrome();
  // Where rows and pills were painted, for dropping a dragged tab (`drag.ts`).
  const geometry = useMemo(newGeometry, []);
  const swipe = useRef<Swipe>(NO_SWIPE);
  const controls = chrome.titleBar === "unified" ? chrome.controls : null;
  // Where the platform places the lights, they come to the sidebar (`window-lights.ts`).
  const frame = sidebarFrame(controls, floating, chrome.movable === true);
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
      // Two fingers sideways switch Space (the next one to the left).
      onWheel={(event) => {
        const { swipe: next, by } = swiped(swipe.current, event.dx, event.dy, Date.now());
        swipe.current = next;
        if (by !== null) dispatch({ type: "cycleSpace", by });
      }}
      material={floating ? look.material : undefined}
      materialTint={floating ? look.materialTint : undefined}
      style={floating ? { ...base, ...float } : { ...base, flex: 1 }}
    >
      {floating ? <GlassTint color={look.tint} radius={11} /> : null}
      <TopRow
        tab={activeTab(state)}
        dispatch={dispatch}
        start={frame.left + frame.padX}
        pinned={!floating}
        atEnd={lightsAtEnd(state.prefs.sidebarSide, chrome.movable === true)}
      />
      <Address state={state} dispatch={dispatch} />
      {state.pins.length > 0 ? <Pins state={state} dispatch={dispatch} /> : null}
      <View style={{ flex: 1, gap: SPACE.xs, overflow: "scroll" }}>
        <SpaceTabs state={state} dispatch={dispatch} platform={platform} geometry={geometry} />
      </View>
      <SidebarNowPlaying dispatch={dispatch} />
      <SpacesRow state={state} dispatch={dispatch} geometry={geometry} />
    </View>
  );
}

function TopRow({
  tab,
  dispatch,
  start,
  pinned,
  atEnd,
}: {
  tab: Tab | null;
  dispatch: Dispatch;
  /** Where the row starts in the window (the sidebar's left and its padding). */
  start: number;
  pinned: boolean;
  /** The lights end the row (a sidebar on the right, `lightsAtEnd`): the buttons come first. */
  atEnd: boolean;
}): React.ReactElement {
  const chrome = useWindowChrome();
  // Window pixels the controls take, less where the row starts (placed: at its start).
  const controls = chrome.titleBar === "unified" && chrome.controls ? chrome.controls : null;
  const reserve = lightsReserve(controls, start, chrome.movable === true);
  // Mirrored with the lights at the end: the buttons at the row's start, the lights' room after them.
  const room = <View style={{ width: reserve }} />;
  return (
    <View style={{ flexDirection: "row", alignItems: "center", height: ROW, ...(atEnd ? { paddingRight: 2 } : { paddingLeft: 2 }) }}>
      {atEnd ? null : room}
      <View style={{ flexDirection: "row", gap: SPACE.xs, ...(atEnd ? { marginRight: "auto" } : { marginLeft: "auto" }) }}>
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
      {atEnd ? room : null}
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
      {state.pins.map((pin) => {
        // The Favorite's site playing in a tab, in any Space: its speaker, a press mutes it.
        const playing = favoritePlaying(state, pin);
        return (
          <View
            key={pin.id}
            accessibilityRole="button"
            accessibilityLabel={pin.title}
            onPress={() => dispatch({ type: "openPin", pin: pin.id })}
            onContextMenu={(event) => dispatch({ type: "openPinMenu", pin: pin.id, x: event.x, y: event.y })}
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
            {playing ? (
              <View
                accessibilityRole="button"
                accessibilityLabel={playing.muted ? `Unmute ${pin.title}` : `Mute ${pin.title}`}
                onPress={() => dispatch({ type: "mute", tab: playing.id, muted: !playing.muted })}
                style={{
                  position: "absolute",
                  top: 3,
                  right: 3,
                  width: 18,
                  height: 18,
                  borderRadius: squircle(18),
                  alignItems: "center",
                  justifyContent: "center",
                  backgroundColor: playing.muted ? theme.field : theme.accentWash,
                  hoverBackgroundColor: theme.fieldHover,
                }}
              >
                <Icon name={playing.muted ? "muted" : "sound"} size={11} color={playing.muted ? theme.mute : theme.accentInk} />
              </View>
            ) : null}
          </View>
        );
      })}
    </View>
  );
}
