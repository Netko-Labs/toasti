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
import { useMemo, useRef, useState } from "react";
import type { GlassLook } from "../glass.ts";
import type { Platform } from "../platform.ts";
import { showAddress } from "../state/address.ts";
import { activeTab, blankTab, currentSpace } from "../state/reduce.ts";
import { favoritePlaying, favoriteTab } from "../state/spaces.ts";
import type { Action, BrowserState, Pin, Tab } from "../state/types.ts";
import { HEIGHT, RADIUS, SHADOW, SPACE, squircle, TYPE, useTheme } from "../theme.ts";
import { NO_SWIPE, newGeometry, type Swipe, swiped } from "./drag.ts";
import { Icon } from "./icons.tsx";
import { lightsAtEnd, lightsReserve, ROW, sidebarFrame } from "./lights.ts";
import { SidebarNowPlaying } from "./NowPlaying.tsx";
import { Favicon, GlassTint, IconButton } from "./parts.tsx";
import { favoriteSlots, fitHost, PLAYING_FAVORITE_MIN, ROW_ADVANCE } from "./sidebar-fit.ts";
import { NewTab, SpaceTabs } from "./SidebarTabs.tsx";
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
  // The tabs' room as laid out: now playing folds its card before they keep less than three rows.
  const [tabsHeight, setTabsHeight] = useState<number | null>(null);
  const controls = chrome.titleBar === "unified" ? chrome.controls : null;
  // Where the platform places the lights, they come to the sidebar (`window-lights.ts`).
  const macButtons = platform === "mac" && chrome.movable === true;
  const frame = sidebarFrame(macButtons ? null : controls, floating, chrome.movable === true);
  const base: ViewStyle = {
    width: SIDEBAR_WIDTH,
    paddingTop: frame.padTop,
    paddingBottom: SPACE.md,
    paddingHorizontal: frame.padX,
    gap: SPACE.sm,
  };
  // The rows' width inside the sidebar's padding.
  const inner = SIDEBAR_WIDTH - 2 * frame.padX;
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
        macButtons={macButtons}
        dispatch={dispatch}
        start={frame.left + frame.padX}
        pinned={!floating}
        atEnd={lightsAtEnd(state.prefs.sidebarSide, chrome.movable === true)}
      />
      <Address state={state} dispatch={dispatch} width={inner} />
      {state.pins.length > 0 ? <Pins state={state} dispatch={dispatch} width={inner} /> : null}
      <View
        onLayout={(bounds) => setTabsHeight((was) => (was !== null && Math.abs(was - bounds.height) < 1 ? was : bounds.height))}
        style={{ flex: 1, gap: SPACE.xs, overflow: "scroll" }}
      >
        <SpaceTabs state={state} dispatch={dispatch} platform={platform} geometry={geometry} />
      </View>
      {/* New tab stays in one place, under the tabs and over playback (`newtab-row`). */}
      <NewTab dispatch={dispatch} platform={platform} />
      <SidebarNowPlaying dispatch={dispatch} tabsHeight={tabsHeight} />
      <SpacesRow state={state} dispatch={dispatch} geometry={geometry} />
    </View>
  );
}

function TopRow({
  macButtons,
  tab,
  dispatch,
  start,
  pinned,
  atEnd,
}: {
  tab: Tab | null;
  macButtons: boolean;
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
  const reserve = macButtons && controls ? controls.width + SPACE.sm : lightsReserve(controls, start, chrome.movable === true);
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

/**
 * The address: the host first, whole where it fits (cut in its middle where
 * it can't, its domain ending kept: `fitHost`), and the path in what is left
 * (`address-host`).
 */
function Address({ state, dispatch, width }: { state: BrowserState; dispatch: Dispatch; width: number }): React.ReactElement {
  const theme = useTheme();
  const tab = blankTab(state) ? null : activeTab(state);
  const shown = tab ? showAddress(tab.url) : null;
  // The room for words: less the field's insets, the lock and its gap.
  const room = width - 2 * SPACE.md - 13 - SPACE.sm;
  const host = shown ? fitHost(shown.host, room) : "";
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
          <View style={{ flexShrink: host.length * ROW_ADVANCE <= room ? 0 : 1 }}>
            <Text numberOfLines={1} style={{ fontSize: TYPE.row, color: theme.ink }}>
              {host}
            </Text>
          </View>
          {shown.rest !== "" && host === shown.host ? (
            <View style={{ flex: 1 }}>
              <Text numberOfLines={1} style={{ fontSize: TYPE.row, color: theme.mute }}>
                {shown.rest}
              </Text>
            </View>
          ) : null}
        </View>
      ) : (
        <Text style={{ fontSize: TYPE.row, color: theme.mute }}>Search or type an address</Text>
      )}
    </View>
  );
}

/**
 * The Favorites: four slots; past four, three and a `+N` that opens the rest
 * in a grid under the row, scrolling past two rows (`favorites-overflow`).
 * A Favorite whose site plays takes a wider tile with two targets of 28 px,
 * the site and its speaker, so a miss on mute never opens it (`hit-targets`).
 */
function Pins({ state, dispatch, width }: { state: BrowserState; dispatch: Dispatch; width: number }): React.ReactElement {
  const theme = useTheme();
  const [open, setOpen] = useState(false);
  const space = currentSpace(state);
  const openTabs = new Map(state.pins.map((pin) => [pin.id, favoriteTab(space, pin)] as const));
  const active = state.pins.find((pin) => openTabs.get(pin.id)?.id === space.active);
  // Keep the hidden row's mute control available, even after the tab goes quiet.
  const playing = new Map(state.pins.map((pin) => {
    const tab = openTabs.get(pin.id);
    return [pin.id, tab?.audible || tab?.muted ? tab : favoritePlaying(state, pin)] as const;
  }));
  const { shown, overflow } = favoriteSlots(
    state.pins,
    new Set(state.pins.filter((pin) => playing.get(pin.id)).map((pin) => pin.id)),
    width,
    active?.id,
  );
  const tile = (pin: Pin, grid: boolean) => (
    <Favorite key={pin.id} pin={pin} active={pin === active} playing={playing.get(pin.id) ?? null} grid={grid} dispatch={dispatch} />
  );
  const shownOpen = open && overflow.length > 0;
  return (
    <View style={{ gap: SPACE.sm }}>
      <View style={{ flexDirection: "row", gap: SPACE.sm }}>
        {shown.map((pin) => tile(pin, false))}
        {overflow.length > 0 ? (
          <View
            accessibilityRole="button"
            accessibilityLabel={shownOpen ? "Hide the other Favorites" : `${overflow.length} more Favorites`}
            accessibilityState={{ expanded: shownOpen }}
            onPress={() => setOpen(!shownOpen)}
            style={{
              flex: 1,
              minWidth: HEIGHT.row,
              height: HEIGHT.row,
              borderRadius: RADIUS.control,
              alignItems: "center",
              justifyContent: "center",
              backgroundColor: shownOpen ? theme.fieldHover : theme.field,
              hoverBackgroundColor: theme.fieldHover,
            }}
          >
            {shownOpen ? (
              <Icon name="chevronDown" size={14} color={theme.ink} />
            ) : (
              <Text style={{ fontSize: TYPE.row, fontWeight: "semibold", color: theme.ink }}>{`+${overflow.length}`}</Text>
            )}
          </View>
        ) : null}
      </View>
      {shownOpen ? (
        <View
          accessibilityLabel="More Favorites"
          style={{
            display: "grid",
            gridTemplateColumns: ["1fr", "1fr", "1fr"],
            gap: SPACE.sm,
            maxHeight: 2 * HEIGHT.row + SPACE.sm,
            overflow: "scroll",
          }}
        >
          {overflow.map((pin) => tile(pin, true))}
        </View>
      ) : null}
    </View>
  );
}

/** One Favorite: its favicon opens it; playing, a speaker beside it mutes the tab that plays it. */
function Favorite({
  pin,
  active,
  playing,
  grid,
  dispatch,
}: {
  pin: Pin;
  active: boolean;
  playing: Tab | null;
  /** In the overflow grid: its cell's width, not a share of the row. */
  grid: boolean;
  dispatch: Dispatch;
}): React.ReactElement {
  const theme = useTheme();
  const open = () => dispatch({ type: "openPin", pin: pin.id });
  const menu = (event: { x: number; y: number }) => dispatch({ type: "openPinMenu", pin: pin.id, x: event.x, y: event.y });
  const size: ViewStyle = grid ? {} : playing ? { flex: 1.6, minWidth: PLAYING_FAVORITE_MIN } : { flex: 1, minWidth: HEIGHT.row };
  const surface: ViewStyle = {
    backgroundColor: active ? theme.accentWash : theme.field,
    borderWidth: active ? 1.5 : 0,
    borderColor: theme.focus,
  };
  if (!playing) {
    return (
      <View
        accessibilityRole="button"
        accessibilityLabel={pin.title}
        accessibilityState={{ selected: active }}
        onPress={open}
        onContextMenu={menu}
        style={{
          ...size,
          height: HEIGHT.row,
          borderRadius: RADIUS.control,
          ...surface,
          hoverBackgroundColor: active ? undefined : theme.fieldHover,
          alignItems: "center",
          justifyContent: "center",
        }}
      >
        <Favicon favicon={pin.favicon} />
      </View>
    );
  }
  return (
    <View
      onContextMenu={menu}
      style={{
        ...size,
        flexDirection: "row",
        alignItems: "center",
        gap: SPACE.xs,
        height: HEIGHT.row,
        paddingHorizontal: 2,
        borderRadius: RADIUS.control,
        ...surface,
      }}
    >
      <View
        accessibilityRole="button"
        accessibilityLabel={pin.title}
        accessibilityState={{ selected: active }}
        onPress={open}
        style={{
          flex: 1,
          minWidth: HEIGHT.small,
          height: HEIGHT.small,
          borderRadius: squircle(HEIGHT.small),
          alignItems: "center",
          justifyContent: "center",
          hoverBackgroundColor: theme.fieldHover,
        }}
      >
        <Favicon favicon={pin.favicon} />
      </View>
      <View
        accessibilityRole="button"
        accessibilityLabel={playing.muted ? `Unmute ${pin.title}` : `Mute ${pin.title}`}
        onPress={() => dispatch({ type: "mute", tab: playing.id, muted: !playing.muted })}
        style={{
          width: HEIGHT.small,
          height: HEIGHT.small,
          flexShrink: 0,
          borderRadius: squircle(HEIGHT.small),
          alignItems: "center",
          justifyContent: "center",
          backgroundColor: playing.muted ? undefined : theme.accentWash,
          hoverBackgroundColor: theme.fieldHover,
        }}
      >
        <Icon name={playing.muted ? "muted" : "sound"} size={13} color={playing.muted ? theme.mute : theme.accentInk} />
      </View>
    </View>
  );
}
