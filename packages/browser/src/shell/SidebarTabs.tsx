/**
 * The Space's tabs in the sidebar, as the high-fidelity screens draw them
 * (`tasks/hifi`, `Main`). Pinned tabs come first, followed by folders
 * (one level, opened and closed from their row), then a line and Today's
 * tabs with a heading when there are any.
 * New tab is the sidebar's, just under the tabs, in one place (`newtab-row`). A click shows a tab; ⇧ click adds the range to
 * the selection and ❖ click (Ctrl elsewhere) toggles one; a right click
 * opens the tab's menu (`SpaceOverlays.tsx`). Pressing a tab and moving
 * drags it to a place in the list, a folder or another Space. A folder
 * or Space takes the selection with it. Escape cancels the drag.
 */
import { Text, View } from "@mirinjs/metal";
import { createContext, useContext, useEffect, useRef } from "react";
import { type Platform, shortcutKey, shortcutLabel } from "../platform.ts";
import { activeTab, currentSpace } from "../state/reduce.ts";
import { internalPage } from "../state/internal.ts";
import { fromLayoutPage, keyedPage, MAX_PANES, panesOf, splitCandidates, splitOf } from "../state/panes.ts";
import { pagesIn } from "../state/split.ts";
import { sidebarTabs, tabLabel } from "../state/spaces.ts";
import type { Action, BrowserState, Folder, Space, Tab, TabRows } from "../state/types.ts";
import { HEIGHT, RADIUS, SHADOW, SPACE, TYPE, useTheme } from "../theme.ts";
import { dropTarget, type Geometry, pastSlop } from "./drag.ts";
import { FolderMark } from "./FolderIcon.tsx";
import { HoverCards } from "./hover-card.ts";
import { Icon } from "./icons.tsx";
import { Favicon, IconButton, PAGE_ICONS, surfaceIsDark } from "./parts.tsx";

type Dispatch = (action: Action) => void;

/** A drag over the page, as the row keeps it (`dropTarget`'s `{ split: true }`). */
const SPLIT_OVER = JSON.stringify({ split: true });

/** A row in the list: a pill, 34 px (the mockups'), or 28 px with snug tab rows (Settings › Appearance). */
export const rowHeight = (rows: TabRows): number => (rows === "snug" ? 28 : 34);

const RowHeight = createContext(rowHeight("roomy"));

export function SpaceTabs({
  state,
  dispatch,
  platform,
  geometry,
}: {
  state: BrowserState;
  dispatch: Dispatch;
  platform: Platform;
  geometry: Geometry;
}): React.ReactElement {
  const space = currentSpace(state);
  const rows = sidebarTabs(space, state.pins);
  const pinned = rows.filter((tab) => tab.pinned);
  const today = rows.filter((tab) => !tab.pinned && tab.folder === undefined);
  const drag = state.drag;
  const destination = drag?.over && "folder" in drag.over ? drag.over.folder : null;
  // The line where the dragged tab would land: before the tab at that place (counted without it).
  const rest = drag ? space.tabs.filter((tab) => tab.id !== drag.tab) : [];
  const landing = drag?.over && "index" in drag.over ? (rest[drag.over.index]?.id ?? "end") : null;
  // A split is one row, at the shown tab's place; its panes and a Glance have no rows of their own.
  const split = splitOf(space);
  const shown = space.tabs.find((tab) => tab.id === space.active) ?? null;
  const row = (tab: Tab, indent = 0): React.ReactElement | null => {
    if (tab.pane) return null;
    return (
      <View key={tab.id}>
        {landing === tab.id ? <DropLine /> : null}
        {split && shown && tab.id === shown.id ? (
          <SplitRow space={space} shown={shown} pages={pagesIn(split.tree)} dispatch={dispatch} geometry={geometry} indent={indent} />
        ) : (
          <TabRow tab={tab} space={space} state={state} indent={indent} dispatch={dispatch} platform={platform} geometry={geometry} />
        )}
      </View>
    );
  };
  return (
    <RowHeight.Provider value={rowHeight(state.prefs.tabRows)}>
      {pinned.map((tab) => row(tab))}
      {space.folders.map((folder) => (
        <View key={folder.id} style={{ gap: SPACE.xs }}>
          <FolderRow
            folder={folder}
            count={space.tabs.filter((tab) => tab.folder === folder.id).length}
            target={destination === folder.id}
            geometry={geometry}
            dispatch={dispatch}
          />
          {folder.open ? rows.filter((tab) => !tab.pinned && tab.folder === folder.id).map((tab) => row(tab, 1)) : null}
        </View>
      ))}
      {today.length > 0 && (pinned.length > 0 || space.folders.length > 0) ? <Line /> : null}
      {today.length > 0 ? <Heading text="Today" /> : null}
      {today.map((tab) => row(tab))}
      {landing === "end" ? <DropLine /> : null}
    </RowHeight.Provider>
  );
}

/** The line between what the Space keeps and Today's tabs. */
function Line(): React.ReactElement {
  const theme = useTheme();
  return <View style={{ height: 1, marginTop: SPACE.sm, marginLeft: 10, marginRight: 10, backgroundColor: theme.line }} />;
}

function Heading({ text }: { text: string }): React.ReactElement {
  const theme = useTheme();
  return (
    <View style={{ height: 30, justifyContent: "flex-end", paddingLeft: 10, paddingBottom: 6 }}>
      <Text numberOfLines={1} style={{ fontSize: TYPE.caption, fontWeight: "semibold", color: theme.mute }}>
        {text}
      </Text>
    </View>
  );
}

function DropLine(): React.ReactElement {
  const theme = useTheme();
  return <View style={{ height: 2, marginLeft: SPACE.sm, marginRight: SPACE.sm, borderRadius: 1, backgroundColor: theme.focus }} />;
}

function FolderRow({ folder, count, target, geometry, dispatch }: {
  folder: Folder;
  count: number;
  target: boolean;
  geometry: Geometry;
  dispatch: Dispatch;
}): React.ReactElement {
  const theme = useTheme();
  const height = useContext(RowHeight);
  useEffect(() => () => void geometry.folders.delete(folder.id), [geometry, folder.id]);
  return (
    <View
      accessibilityRole="button"
      accessibilityLabel={`Folder ${folder.name}, ${count} ${count === 1 ? "tab" : "tabs"}`}
      accessibilityState={{ expanded: folder.open }}
      onLayout={(bounds) => geometry.folders.set(folder.id, bounds)}
      onPress={() => dispatch({ type: "toggleFolder", folder: folder.id })}
      onContextMenu={(event) => dispatch({ type: "openFolderMenu", folder: folder.id, x: event.x, y: event.y })}
      style={{
        flexDirection: "row",
        alignItems: "center",
        gap: 10,
        height,
        paddingLeft: 10,
        paddingRight: SPACE.xs,
        borderRadius: RADIUS.pill,
        backgroundColor: target ? theme.accentWash : undefined,
        hoverBackgroundColor: target ? undefined : theme.fieldHover,
      }}
    >
      {target ? (
        <View style={{
          position: "absolute", top: 0, left: 0, right: 0, bottom: 0,
          borderRadius: RADIUS.pill, borderWidth: 2, borderColor: theme.focus,
        }} />
      ) : null}
      <FolderMark icon={folder.icon} open={folder.open} target={target} />
      <View style={{ flex: 1 }}>
        <Text numberOfLines={1} style={{ fontSize: TYPE.row, fontWeight: "medium", color: theme.ink }}>
          {folder.name}
        </Text>
      </View>
      {target ? (
        <Icon name="plus" size={16} color={theme.accentInk} weight="bold" />
      ) : count === 0 ? (
        <IconButton
          icon="more"
          label={`Options for ${folder.name}`}
          onPress={() => {
            const box = geometry.folders.get(folder.id);
            if (box) dispatch({ type: "openFolderMenu", folder: folder.id, x: box.x, y: box.y + box.height });
          }}
        />
      ) : (
        <View style={{ flexDirection: "row", alignItems: "center", gap: 6, paddingRight: 6 }}>
          <Text style={{ fontSize: TYPE.caption, color: theme.mute }}>{count}</Text>
          <Icon name={folder.open ? "chevronDown" : "chevronRight"} size={12} color={theme.mute} weight="bold" />
        </View>
      )}
    </View>
  );
}

function TabRow({
  tab,
  space,
  state,
  indent,
  dispatch,
  platform,
  geometry,
}: {
  tab: Tab;
  space: Space;
  state: BrowserState;
  indent: number;
  dispatch: Dispatch;
  platform: Platform;
  geometry: Geometry;
}): React.ReactElement {
  const theme = useTheme();
  const height = useContext(RowHeight);
  const page = internalPage(tab.url);
  const active = tab.id === space.active;
  const selected = state.selected.includes(tab.id);
  const dragged = state.drag?.tab === tab.id;
  // Asleep: Chrome let its page go to save memory, and loads it again when it's shown (the Tab row states).
  const asleep = tab.sleep === "discarded" && !active;
  // A press that became a drag is not also a click.
  const press = useRef<{ x: number; y: number; dragging: boolean; over: string } | null>(null);
  const draggedLast = useRef(false);
  useEffect(() => () => void geometry.rows.delete(tab.id), [geometry, tab.id]);
  // After Escape, ignore further movement until the next press.
  useEffect(() => {
    if (!dragged && press.current?.dragging) press.current = null;
  }, [dragged]);
  const toggleKey = shortcutKey(platform) === "super" ? "super" : "control";
  const point = useContext(HoverCards);
  return (
    <View
      accessibilityRole="tab"
      accessibilityLabel={asleep ? `${tabLabel(tab)}, asleep` : tabLabel(tab)}
      accessibilityState={{ selected: active }}
      onLayout={(bounds) => geometry.rows.set(tab.id, { ...bounds, folder: tab.folder })}
      onHoverChange={(on) => {
        const at = geometry.rows.get(tab.id);
        const note = asleep ? "Asleep to save memory" : tab.muted ? "Muted" : tab.audible ? "Playing sound" : undefined;
        point(tab.id, on && at && !page ? { title: tabLabel(tab), url: tab.url, at, ...(note ? { note } : {}) } : null);
      }}
      onPress={(info) => {
        if (draggedLast.current) {
          draggedLast.current = false;
          return;
        }
        if (info.modifiers.shift) dispatch({ type: "selectTab", tab: tab.id, how: "range" });
        else if (info.modifiers[toggleKey]) dispatch({ type: "selectTab", tab: tab.id, how: "toggle" });
        else dispatch({ type: "activate", tab: tab.id });
      }}
      onContextMenu={(event) => dispatch({ type: "openTabMenu", tab: tab.id, x: event.x, y: event.y })}
      onPointer={(event) => {
        if (event.phase === "down") {
          press.current = { x: event.x, y: event.y, dragging: false, over: "" };
          draggedLast.current = false;
          return;
        }
        const held = press.current;
        if (!held) return;
        if (event.phase === "move") {
          if (!held.dragging && !pastSlop(held, event.x, event.y)) return;
          held.dragging = true;
          draggedLast.current = true;
          const canSplit =
            panesOf(space).panes.length < MAX_PANES - 1 && splitCandidates(space, activeTab(state), state.engine).some((t) => t.id === tab.id);
          const over = dropTarget(geometry, event.x, event.y, tab.id, space.tabs.map((t) => t.id), space.id, canSplit);
          const key = JSON.stringify(over);
          if (key !== held.over) {
            held.over = key;
            dispatch({ type: "dragTab", drag: { tab: tab.id, over } });
          }
          return;
        }
        press.current = null;
        if (!held.dragging) return;
        dispatch({ type: "dropTab" });
        // Dropped on the page: it shows beside it.
        if (held.over === SPLIT_OVER) dispatch({ type: "splitWith", tab: tab.id });
      }}
      style={{
        flexDirection: "row",
        alignItems: "center",
        gap: 10,
        height,
        marginLeft: indent * 18,
        paddingLeft: 10,
        paddingRight: SPACE.xs,
        borderRadius: RADIUS.pill,
        opacity: dragged ? 0.5 : 1,
        backgroundColor: active ? theme.active : selected ? theme.accentWash : undefined,
        hoverBackgroundColor: active || selected ? undefined : theme.fieldHover,
        shadow: active && !surfaceIsDark(theme) ? SHADOW.lift : undefined,
      }}
    >
      {page ? (
        <View style={{ width: 17, height: 17, flexShrink: 0, alignItems: "center", justifyContent: "center" }}>
          <Icon name={PAGE_ICONS[page]} size={17} color={theme.accentInk} weight="fill" />
        </View>
      ) : (
        <View style={{ opacity: asleep ? 0.45 : 1, flexShrink: 0 }}>
          <Favicon favicon={tab.favicon} size={17} />
        </View>
      )}
      <View style={{ flex: 1 }}>
        <Text
          numberOfLines={1}
          style={{ fontSize: TYPE.row, fontWeight: active ? "semibold" : "medium", color: active ? theme.activeInk : asleep ? theme.mute : theme.ink }}
        >
          {tabLabel(tab)}
        </Text>
      </View>
      {tab.audible || tab.muted ? <SoundTile tab={tab} dispatch={dispatch} /> : null}
      {asleep ? <Icon name="moon" size={14} color={theme.off} /> : null}
      {tab.pinned ? <Icon name="pin" size={13} color={theme.mute} /> : null}
      {active && !tab.pinned ? (
        <IconButton icon="close" label={`Close ${tabLabel(tab)}`} size={26} onPress={() => dispatch({ type: "close", tab: tab.id })} />
      ) : null}
    </View>
  );
}

/**
 * A split's row (the `Split` board): one pill for the pages shown at once, in their reading order.
 * The page with the keys shows its title; the others are their favicons, and a press gives one
 * the keys. A right click opens that tab's menu.
 */
function SplitRow({
  space,
  shown,
  pages,
  dispatch,
  geometry,
  indent,
}: {
  space: Space;
  shown: Tab;
  pages: readonly string[];
  dispatch: Dispatch;
  geometry: Geometry;
  indent: number;
}): React.ReactElement {
  const theme = useTheme();
  const height = useContext(RowHeight);
  const tabs = pages.flatMap((page) => {
    const id = fromLayoutPage(shown, page);
    const tab = space.tabs.find((t) => t.id === id);
    return tab ? [tab] : [];
  });
  // While a Glance has the keys, the page area's page keeps its title here.
  const keyedId = keyedPage(space, shown)?.id;
  const keyed = tabs.some((tab) => tab.id === keyedId) ? keyedId : shown.id;
  useEffect(() => () => void geometry.rows.delete(shown.id), [geometry, shown.id]);
  return (
    <View
      accessibilityRole="tab"
      accessibilityLabel={`Split view: ${tabs.map(tabLabel).join(", ")}`}
      accessibilityState={{ selected: true }}
      onLayout={(bounds) => geometry.rows.set(shown.id, { ...bounds, folder: shown.folder })}
      style={{
        flexDirection: "row",
        alignItems: "center",
        gap: 3,
        height,
        marginLeft: indent * 18,
        paddingLeft: SPACE.xs,
        paddingRight: 10,
        borderRadius: RADIUS.pill,
        backgroundColor: theme.active,
        shadow: surfaceIsDark(theme) ? undefined : SHADOW.lift,
      }}
    >
      {tabs.map((tab) =>
        tab.id === keyed ? (
          <View
            key={tab.id}
            accessibilityRole="tab"
            accessibilityLabel={`${tabLabel(tab)}, has the keys`}
            accessibilityState={{ selected: true }}
            onContextMenu={(event) => dispatch({ type: "openTabMenu", tab: tab.id, x: event.x, y: event.y })}
            style={{
              flex: 1,
              flexDirection: "row",
              alignItems: "center",
              gap: SPACE.sm,
              height: height - 8,
              paddingHorizontal: 9,
              borderRadius: RADIUS.pill,
              backgroundColor: theme.fieldHover,
            }}
          >
            <Favicon favicon={tab.favicon} size={16} />
            <View style={{ flex: 1 }}>
              <Text numberOfLines={1} style={{ fontSize: TYPE.row, fontWeight: "semibold", color: theme.activeInk }}>
                {tabLabel(tab)}
              </Text>
            </View>
          </View>
        ) : (
          <View
            key={tab.id}
            accessibilityRole="tab"
            accessibilityLabel={tabLabel(tab)}
            onPress={() => dispatch({ type: "focusPane", tab: tab.id })}
            onContextMenu={(event) => dispatch({ type: "openTabMenu", tab: tab.id, x: event.x, y: event.y })}
            style={{
              width: 30,
              height: height - 8,
              flexShrink: 0,
              borderRadius: RADIUS.pill,
              alignItems: "center",
              justifyContent: "center",
              hoverBackgroundColor: theme.fieldHover,
            }}
          >
            <Favicon favicon={tab.favicon} size={16} />
          </View>
        ),
      )}
      <Icon name="split" size={15} color={theme.mute} />
    </View>
  );
}

/**
 * The canvas's status tile for sound (Tab row states): a speaker in the accent while the tab plays,
 * a crossed speaker on a quiet tile while it is muted; a press mutes or unmutes it. The tile is
 * 20 px, its target 28 px of its own beside the close button's (`hit-targets`).
 */
function SoundTile({ tab, dispatch }: { tab: Tab; dispatch: Dispatch }): React.ReactElement {
  const theme = useTheme();
  const muted = tab.muted === true;
  return (
    <View
      accessibilityRole="button"
      accessibilityLabel={muted ? `Unmute ${tabLabel(tab)}` : `Mute ${tabLabel(tab)}`}
      onPress={() => dispatch({ type: "mute", tab: tab.id, muted: !muted })}
      style={{
        width: HEIGHT.small,
        height: HEIGHT.small,
        flexShrink: 0,
        borderRadius: RADIUS.pill,
        alignItems: "center",
        justifyContent: "center",
        hoverBackgroundColor: theme.fieldHover,
      }}
    >
      <Icon name={muted ? "muted" : "sound"} size={15} color={muted ? theme.mute : theme.accentInk} weight={muted ? "regular" : "fill"} />
    </View>
  );
}

export function NewTab({ dispatch, platform, rows = "roomy" }: { dispatch: Dispatch; platform: Platform; rows?: TabRows }): React.ReactElement {
  const theme = useTheme();
  const height = rowHeight(rows);
  return (
    <View
      accessibilityRole="button"
      accessibilityLabel="New tab"
      onPress={() => dispatch({ type: "newTab" })}
      style={{
        flexDirection: "row",
        alignItems: "center",
        gap: 10,
        height,
        marginTop: 2,
        paddingLeft: 10,
        paddingRight: 12,
        borderRadius: RADIUS.pill,
        hoverBackgroundColor: theme.fieldHover,
      }}
    >
      <Icon name="plus" size={16} color={theme.mute} />
      <View style={{ flex: 1 }}>
        <Text style={{ fontSize: TYPE.row, fontWeight: "medium", color: theme.mute }}>New tab</Text>
      </View>
      <Text style={{ fontSize: 11, fontWeight: "medium", color: theme.mute }}>{shortcutLabel(platform, "T")}</Text>
    </View>
  );
}
