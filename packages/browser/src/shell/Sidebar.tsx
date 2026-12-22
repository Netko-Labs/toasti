/**
 * The sidebar, as the high-fidelity screens draw it (`tasks/hifi`, `Main`,
 * `WindowLight`, `WindowRight`, `Compact`): the window controls' place and
 * the page's buttons, the address as a pill (with copy-link), the
 * Favorites on one shelf, the tabs (`SidebarTabs.tsx`), New tab and
 * what plays. The footer holds the Space switcher and its menu
 * (`SpacesRow.tsx`) beside the Library, ringed while a
 * download runs. Two fingers swiped sideways over it go to the next or
 * previous Space. The window controls are the platform's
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
import { Svg, Text, useWindowChrome, View, type ViewStyle } from "@mirinjs/metal";
import { useContext, useMemo, useRef, useState } from "react";
import type { GlassLook } from "../glass.ts";
import type { Platform } from "../platform.ts";
import { showAddress } from "../state/address.ts";
import { cleanLink } from "../state/clean-link.ts";
import { hasSiteControls, zoomBadge } from "../state/site.ts";
import { keyedTab } from "../state/panes.ts";
import { currentSpace } from "../state/reduce.ts";
import { SIDEBAR_WIDTH } from "../state/sidebar-width.ts";
import { favoritePlaying, favoriteTab } from "../state/spaces.ts";
import type { Action, BrowserState, Pin, SidebarSide, Tab } from "../state/types.ts";
import { HEIGHT, RADIUS, SHADOW, SPACE, TYPE, useTheme } from "../theme.ts";
import { type Geometry, NO_SWIPE, newGeometry, type Swipe, swiped } from "./drag.ts";
import { HoverCards, useHoverTarget } from "./hover-card.ts";
import { Icon } from "./icons.tsx";
import { lightsAtEnd, lightsReserve, macReserve, ROW, sidebarFrame } from "./lights.ts";
import { SidebarNowPlaying } from "./NowPlaying.tsx";
import { useCopy } from "./clipboard.ts";
import { GlassPaint } from "./GlassPaint.tsx";
import { Favicon, IconButton } from "./parts.tsx";
import { favoriteShelf, fitHost, ROW_ADVANCE, SHELF_COLUMNS } from "./sidebar-fit.ts";
import { NewTab, SpaceTabs } from "./SidebarTabs.tsx";
import { SpacesRow } from "./SpacesRow.tsx";
import { UpdateRow } from "./UpdateRow.tsx";
import { ROW_SIZES } from "./tab-rows.ts";

export { FLOAT_INSET } from "./lights.ts";
export { pinnedSidebarWidth, SIDEBAR_WIDTH } from "../state/sidebar-width.ts";

type Dispatch = (action: Action) => void;

export function Sidebar({
  state,
  dispatch,
  platform,
  look,
  floating = false,
  width = SIDEBAR_WIDTH,
  windowHeight = 0,
  download = null,
  geometry: shared,
}: {
  state: BrowserState;
  dispatch: Dispatch;
  platform: Platform;
  /** The sidebar's glass (`glassLook`): the floating sidebar wears it on its own pane. */
  look: GlassLook;
  floating?: boolean;
  width?: number;
  /** For the floating pane's gradient. */
  windowHeight?: number;
  /** How far the downloads in progress are, 0 to 1, or null when none runs: the Library's ring. */
  download?: number | null;
  /** Where things were painted, shared with the page area so a tab can be dropped on it (`drag.ts`). */
  geometry?: Geometry;
}): React.ReactElement {
  const theme = useTheme();
  const chrome = useWindowChrome();
  // Where rows and pills were painted, for dropping a dragged tab (`drag.ts`).
  const own = useMemo(newGeometry, []);
  const geometry = shared ?? own;
  const swipe = useRef<Swipe>(NO_SWIPE);
  // The tabs' room as laid out: now playing folds its card before they keep less than three rows.
  const [tabsHeight, setTabsHeight] = useState<number | null>(null);
  const controls = chrome.titleBar === "unified" ? chrome.controls : null;
  // Where the platform places the lights, they come to the sidebar (`window-lights.ts`).
  const macButtons = platform === "mac" && chrome.movable === true;
  const frame = sidebarFrame(macButtons ? null : controls, floating, chrome.movable === true);
  // The floating pane's border takes its room from the padding, or its rows sit 1 px off the lights.
  const border = floating ? 1 : 0;
  const base: ViewStyle = {
    width,
    paddingTop: Math.max(0, frame.padTop - border),
    paddingBottom: SPACE.md - border,
    paddingHorizontal: frame.padX - border,
    gap: SPACE.sm,
  };
  // The rows' width inside the sidebar's padding.
  const inner = width - 2 * frame.padX;
  const float: ViewStyle = {
    position: "absolute",
    left: frame.left,
    top: frame.top,
    bottom: frame.left,
    borderRadius: RADIUS.frame,
    borderWidth: border,
    borderColor: theme.popLine,
    backgroundColor: theme.toolbar,
    shadow: SHADOW.sheet,
  };
  return (
    // The sidebar is the window's title bar: its empty places move the window
    // (double-click zooms it), and its buttons, tabs and fields keep their clicks.
    <View
      dragRegion
      accessibilityLabel={floating ? "Sidebar" : undefined}
      // A right click on its empty places: new things, and how it sits (`SpaceOverlays.tsx`).
      onContextMenu={(event) => dispatch({ type: "openMenu", menu: "sidebarMenu", x: event.x, y: event.y })}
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
      {floating ? (
        <GlassPaint
          look={look}
          box={{ width: width - 2, height: windowHeight - frame.top - frame.left - 2, sidebar: { x: 0, width: width - 2 } }}
          radius={RADIUS.frame - 1}
        />
      ) : null}
      <TopRow
        tab={keyedTab(state)}
        macButtons={macButtons}
        compact={width < 222}
        dispatch={dispatch}
        start={frame.left + frame.padX}
        padX={frame.padX}
        pinned={!floating}
        side={state.prefs.sidebarSide}
      />
      <Address state={state} dispatch={dispatch} width={inner} />
      {state.pins.length > 0 ? <Shelf state={state} dispatch={dispatch} /> : null}
      <View
        onLayout={(bounds) => {
          geometry.viewport = bounds;
          setTabsHeight((was) => (was !== null && Math.abs(was - bounds.height) < 1 ? was : bounds.height));
        }}
        style={{ flex: 1, gap: 2, overflow: "scroll" }}
      >
        <SpaceTabs state={state} dispatch={dispatch} platform={platform} geometry={geometry} />
        {/* New tab follows the tabs, in one place (`newtab-row`). */}
        <NewTab dispatch={dispatch} platform={platform} rows={state.prefs.tabRows} />
      </View>
      <SidebarNowPlaying dispatch={dispatch} tabsHeight={tabsHeight} />
      <UpdateRow />
      <View style={{ flexDirection: "row", alignItems: "center", gap: SPACE.xs, height: 48 }}>
        <View style={{ flex: 1, minWidth: 0 }}>
          <SpacesRow state={state} dispatch={dispatch} geometry={geometry} platform={platform} />
        </View>
        <LibraryButton download={download} dispatch={dispatch} />
      </View>
    </View>
  );
}

/** The first row's own inset on the lights' side. */
const ROW_INSET = 2;

function TopRow({
  macButtons,
  compact,
  tab,
  dispatch,
  start,
  padX,
  pinned,
  side,
}: {
  tab: Tab | null;
  macButtons: boolean;
  compact: boolean;
  dispatch: Dispatch;
  /** Where the row starts in the window (the sidebar's left and its padding). */
  start: number;
  /** The sidebar's own padding. */
  padX: number;
  pinned: boolean;
  side: SidebarSide;
}): React.ReactElement {
  const chrome = useWindowChrome();
  const atEnd = lightsAtEnd(side, chrome.movable === true);
  // Window pixels the controls take, less where the row starts (placed: at its start).
  const controls = chrome.titleBar === "unified" && chrome.controls ? chrome.controls : null;
  const reserve = macButtons && controls ? macReserve(controls, padX + ROW_INSET, compact ? SPACE.xs : SPACE.sm) : lightsReserve(controls, start, chrome.movable === true);
  // Mirrored with the lights at the end: the buttons at the row's start, the lights' room after them.
  const room = <View style={{ width: reserve }} />;
  // The narrowest sidebar has no room for four full buttons beside the lights.
  const size = compact ? 26 : ROW;
  return (
    <View style={{ flexDirection: "row", alignItems: "center", height: ROW, ...(atEnd ? { paddingRight: ROW_INSET } : { paddingLeft: ROW_INSET }) }}>
      {atEnd ? null : room}
      <View style={{ flexDirection: "row", gap: compact ? 0 : SPACE.xs, ...(atEnd ? { marginRight: "auto" } : { marginLeft: "auto" }) }}>
        <IconButton
          size={size}
          icon={side === "right" ? "sidebarRight" : "sidebar"}
          label={pinned ? "Hide sidebar" : "Pin sidebar"}
          on={!pinned}
          onPress={() => dispatch({ type: "toggleSidebar" })}
        />
        <IconButton size={size} icon="back" label="Back" enabled={tab?.canGoBack ?? false} onPress={() => dispatch({ type: "back" })} />
        <IconButton
          size={size}
          icon="forward"
          label="Forward"
          enabled={tab?.canGoForward ?? false}
          onPress={() => dispatch({ type: "forward" })}
        />
        {tab?.loading ? (
          <IconButton size={size} icon="close" label="Stop" onPress={() => dispatch({ type: "stop" })} />
        ) : (
          <IconButton size={size} icon="reload" label="Reload" enabled={tab !== null} onPress={() => dispatch({ type: "reload" })} />
        )}
      </View>
      {atEnd ? room : null}
    </View>
  );
}

/**
 * The address, a pill: the host first, whole where it fits (cut in its
 * middle where it can't, its domain ending kept: `fitHost`), and the path
 * in what is left (`address-host`); a press opens the command bar on it.
 * Copy link, at its end, copies the address without its trackers
 * (`cleanLink`). A web page's address starts with the site controls' button
 * (the sliders, filled while they are open, with the pill ringed in the
 * accent: `SiteControls.tsx`), and shows the page's zoom as a badge when it
 * isn't 100 %, which opens them too.
 */
function Address({ state, dispatch, width }: { state: BrowserState; dispatch: Dispatch; width: number }): React.ReactElement {
  const theme = useTheme();
  const copy = useCopy();
  const [copied, setCopied] = useState(false);
  // In a split, the address is the page with the keys' (`keyedTab`).
  const tab = keyedTab(state);
  const shown = tab ? showAddress(tab.url) : null;
  const copyable = tab !== null && /^(https?|file):/.test(tab.url);
  const controls = hasSiteControls(tab);
  const open = state.overlay?.kind === "siteControls";
  const badge = controls ? zoomBadge(tab) : null;
  // Where the pill is, for the site controls to open under it.
  const at = useRef({ x: 0, y: 0, width: 0, height: 0 });
  const openControls = (): void =>
    dispatch(open ? { type: "closeOverlay" } : { type: "openMenu", menu: "siteControls", x: at.current.x, y: at.current.y + at.current.height + SPACE.sm });
  // The room for words: less the pill's insets, the first circle, copy link's, the badge and the gaps.
  const room = width - 2 * 5 - 26 - SPACE.xs - (copyable ? 26 + SPACE.xs : SPACE.sm) - (badge ? badge.length * 9 + 14 + SPACE.xs : 0);
  const { text } = ROW_SIZES[state.prefs.tabRows];
  const letter = (ROW_ADVANCE * text) / TYPE.row;
  const host = shown ? fitHost(shown.host, room, letter) : "";
  const isCut = shown !== null && (host !== shown.host || (host.length + shown.rest.length) * letter > room);
  const hover = useHoverTarget(useContext(HoverCards), "address", isCut && tab ? { title: "", url: tab.url } : null);
  return (
    <View
      onLayout={(bounds) => {
        at.current = bounds;
        hover.onLayout(bounds);
      }}
      onHoverChange={hover.onHoverChange}
      // Its menu opens under the pill, where the site controls do.
      onContextMenu={() => dispatch({ type: "openMenu", menu: "addressMenu", x: at.current.x, y: at.current.y + at.current.height + SPACE.sm })}
      style={{
        flexDirection: "row",
        alignItems: "center",
        gap: SPACE.xs,
        height: HEIGHT.row,
        // A ring as wide as the inset it takes, so nothing moves as it comes and goes.
        paddingHorizontal: 3,
        borderRadius: RADIUS.pill,
        backgroundColor: theme.field,
        hoverBackgroundColor: theme.fieldHover,
        borderWidth: 2,
        borderColor: open ? theme.accentInk : "#00000000",
      }}
    >
      {controls ? (
        <View
          accessibilityRole="button"
          accessibilityLabel="Site controls"
          accessibilityState={{ expanded: open }}
          onPress={openControls}
          style={{
            width: 26,
            height: 26,
            flexShrink: 0,
            borderRadius: RADIUS.pill,
            alignItems: "center",
            justifyContent: "center",
            backgroundColor: open ? theme.accentWash : undefined,
            hoverBackgroundColor: open ? undefined : theme.fieldHover,
          }}
        >
          <Icon name="sliders" size={16} color={open ? theme.accentInk : theme.mute} weight={open ? "fill" : "regular"} />
        </View>
      ) : null}
      <View
        accessibilityRole="button"
        accessibilityLabel={tab ? `Address: ${tab.url}` : "Search or type an address"}
        onPress={() => dispatch({ type: "openCommand", newTab: false, address: true })}
        style={{ flex: 1, minWidth: 0, flexDirection: "row", alignItems: "center", gap: SPACE.xs, height: HEIGHT.row }}
      >
        {controls ? null : (
          <View style={{ width: 26, height: 26, alignItems: "center", justifyContent: "center", flexShrink: 0 }}>
            <Icon name={shown?.secure ? "lock" : "search"} size={15} color={theme.mute} />
          </View>
        )}
        {shown ? (
          <View style={{ flex: 1, flexDirection: "row", overflow: "hidden" }}>
            <View style={{ flexShrink: host.length * letter <= room ? 0 : 1 }}>
              <Text numberOfLines={1} style={{ fontSize: text, fontWeight: "medium", color: theme.ink }}>
                {host}
              </Text>
            </View>
            {shown.rest !== "" && host === shown.host ? (
              <View style={{ flex: 1 }}>
                <Text numberOfLines={1} style={{ fontSize: text, fontWeight: "medium", color: theme.mute }}>
                  {shown.rest}
                </Text>
              </View>
            ) : null}
          </View>
        ) : (
          <Text style={{ fontSize: text, color: theme.mute }}>Search or type an address</Text>
        )}
      </View>
      {badge ? (
        <View
          accessibilityRole="button"
          accessibilityLabel={`Zoomed to ${badge}: site controls`}
          onPress={openControls}
          style={{ height: 18, paddingHorizontal: 7, flexShrink: 0, borderRadius: RADIUS.pill, justifyContent: "center", backgroundColor: theme.accentWash }}
        >
          <Text style={{ fontSize: 11, fontWeight: "semibold", color: theme.accentInk }}>{badge}</Text>
        </View>
      ) : null}
      {copyable && tab ? (
        <View
          accessibilityRole="button"
          accessibilityLabel={copied ? "Link copied" : "Copy a clean link"}
          onPress={() => {
            copy(cleanLink(tab.url));
            setCopied(true);
            setTimeout(() => setCopied(false), 1500);
          }}
          style={{
            width: 26,
            height: 26,
            flexShrink: 0,
            borderRadius: RADIUS.pill,
            alignItems: "center",
            justifyContent: "center",
            hoverBackgroundColor: theme.fieldHover,
          }}
        >
          <Icon name={copied ? "check" : "link"} size={15} color={copied ? theme.accentInk : theme.mute} weight={copied ? "bold" : "regular"} />
        </View>
      ) : null}
    </View>
  );
}

/**
 * The Favorites, on one shelf: rows of four, two rows at most; past that,
 * the last slot is a `+N` that opens the rest under the shelf, scrolling
 * past two rows (`favorites-overflow`). A Favorite whose site plays takes
 * two slots, its site and its speaker, so a miss on mute never opens it
 * (`hit-targets`).
 */
function Shelf({ state, dispatch }: { state: BrowserState; dispatch: Dispatch }): React.ReactElement {
  const theme = useTheme();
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
  const { rows, overflow } = favoriteShelf(
    state.pins,
    new Set(state.pins.filter((pin) => playing.get(pin.id)).map((pin) => pin.id)),
    active?.id,
  );
  const shownOpen = open && overflow.length > 0;
  const tile = (pin: Pin) => (
    <Favorite key={pin.id} pin={pin} active={pin === active} playing={playing.get(pin.id) ?? null} dispatch={dispatch} />
  );
  const more =
    overflow.length > 0 ? (
      <View
        key="more"
        accessibilityRole="button"
        accessibilityLabel={shownOpen ? "Hide the other Favorites" : `${overflow.length} more Favorites`}
        accessibilityState={{ expanded: shownOpen }}
        onPress={() => setOpen(!shownOpen)}
        style={{
          flex: 1,
          height: HEIGHT.row,
          borderRadius: RADIUS.pill,
          alignItems: "center",
          justifyContent: "center",
          backgroundColor: shownOpen ? theme.fieldHover : undefined,
          hoverBackgroundColor: theme.fieldHover,
        }}
      >
        {shownOpen ? (
          <Icon name="chevronDown" size={14} color={theme.ink} weight="bold" />
        ) : (
          <Text style={{ fontSize: TYPE.caption, fontWeight: "semibold", color: theme.mute }}>{`+${overflow.length}`}</Text>
        )}
      </View>
    ) : null;
  // Rows of four slots: a short row keeps its slots' widths; the `+N` takes the last row's next slot.
  const laid = rows.map((row) => [...row.map(tile)]);
  const last = laid[laid.length - 1];
  if (more && last) last.push(more);
  return (
    <View style={{ gap: SPACE.sm }}>
      <View style={{ padding: SPACE.xs, gap: 0, borderRadius: 20, backgroundColor: theme.field }}>
        {laid.map((row, index) => {
          const used = (rows[index] ?? []).reduce((sum, pin) => sum + (playing.get(pin.id) ? 2 : 1), 0) + (row.length > (rows[index] ?? []).length ? 1 : 0);
          return (
            // biome-ignore lint/suspicious/noArrayIndexKey: the shelf's fixed rows
            <View key={index} style={{ flexDirection: "row" }}>
              {row}
              {used < SHELF_COLUMNS ? <View style={{ flex: SHELF_COLUMNS - used }} /> : null}
            </View>
          );
        })}
      </View>
      {shownOpen ? (
        <View
          accessibilityLabel="More Favorites"
          style={{
            display: "grid",
            gridTemplateColumns: ["1fr", "1fr", "1fr", "1fr"],
            padding: SPACE.xs,
            borderRadius: 20,
            backgroundColor: theme.field,
            maxHeight: 2 * HEIGHT.row + 2 * SPACE.xs,
            overflow: "scroll",
          }}
        >
          {overflow.map(tile)}
        </View>
      ) : null}
    </View>
  );
}

/** One Favorite on the shelf: its favicon opens it; playing, a speaker beside it mutes the tab that plays it. */
function Favorite({
  pin,
  active,
  playing,
  dispatch,
}: {
  pin: Pin;
  active: boolean;
  playing: Tab | null;
  dispatch: Dispatch;
}): React.ReactElement {
  const theme = useTheme();
  const open = () => dispatch({ type: "openPin", pin: pin.id });
  const menu = (event: { x: number; y: number }) => dispatch({ type: "openPinMenu", pin: pin.id, x: event.x, y: event.y });
  const hover = useHoverTarget(useContext(HoverCards), `pin:${pin.id}`, { title: pin.title, url: pin.url });
  const site = (
    <View
      accessibilityRole="button"
      accessibilityLabel={pin.title}
      accessibilityState={{ selected: active }}
      {...hover}
      onPress={open}
      onContextMenu={menu}
      style={{
        flex: 1,
        height: HEIGHT.row,
        borderRadius: 16,
        alignItems: "center",
        justifyContent: "center",
        backgroundColor: active ? theme.active : undefined,
        hoverBackgroundColor: active ? undefined : theme.fieldHover,
      }}
    >
      <Favicon favicon={pin.favicon} size={20} />
    </View>
  );
  if (!playing) return site;
  return (
    <View onContextMenu={menu} style={{ flex: 2, flexDirection: "row", alignItems: "center" }}>
      {site}
      <View
        accessibilityRole="button"
        accessibilityLabel={playing.muted ? `Unmute ${pin.title}` : `Mute ${pin.title}`}
        onPress={() => dispatch({ type: "mute", tab: playing.id, muted: !playing.muted })}
        style={{
          flex: 1,
          height: HEIGHT.row,
          borderRadius: 16,
          alignItems: "center",
          justifyContent: "center",
          hoverBackgroundColor: theme.fieldHover,
        }}
      >
        <Icon name={playing.muted ? "muted" : "sound"} size={16} color={playing.muted ? theme.mute : theme.accentInk} weight={playing.muted ? "regular" : "fill"} />
      </View>
    </View>
  );
}

/** The ring's circle, as Metal tints an `<Svg>`: one colour a layer. */
const ring = (dash: string): string =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><circle cx="16" cy="16" r="14" fill="none" stroke="#000" stroke-width="2" stroke-linecap="round" stroke-dasharray="${dash}" transform="rotate(-90 16 16)"/></svg>`;
const RING_LENGTH = 2 * Math.PI * 14;

/**
 * The Library: bookmarks, history and downloads behind one button (its
 * menu). While a download runs, a ring around it fills as it goes, and the
 * books give way to the download arrow.
 */
function LibraryButton({ download, dispatch }: { download: number | null; dispatch: Dispatch }): React.ReactElement {
  const theme = useTheme();
  const going = download !== null;
  const done = Math.max(0.02, Math.min(1, download ?? 0));
  const at = useRef({ x: 0, y: 0, width: 0, height: 0 });
  return (
    <View
      accessibilityRole="button"
      accessibilityLabel={going ? `Library, a download in progress, ${Math.round(done * 100)}%` : "Library"}
      onLayout={(bounds) => {
        at.current = bounds;
      }}
      // The menu opens over the button, its right edge on the button's (`SpaceOverlays.tsx`).
      onPress={() => dispatch({ type: "openMenu", menu: "libraryMenu", x: at.current.x + at.current.width, y: at.current.y - SPACE.xs })}
      style={{ width: 32, height: 32, flexShrink: 0, borderRadius: RADIUS.pill, alignItems: "center", justifyContent: "center", hoverBackgroundColor: theme.fieldHover }}
    >
      {going ? (
        <>
          <View style={{ position: "absolute", top: 0, left: 0 }}>
            <Svg markup={ring(`${RING_LENGTH} 0`)} size={32} color={theme.line} />
          </View>
          <View style={{ position: "absolute", top: 0, left: 0 }}>
            <Svg markup={ring(`${(RING_LENGTH * done).toFixed(1)} ${RING_LENGTH.toFixed(1)}`)} size={32} color={theme.accentInk} />
          </View>
          <Icon name="download" size={15} color={theme.accentInk} weight="bold" />
        </>
      ) : (
        <Icon name="library" size={18} color={theme.mute} />
      )}
    </View>
  );
}
