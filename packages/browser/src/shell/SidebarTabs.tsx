/**
 * The Space's tabs in the sidebar, as the Spaces board draws them: its
 * pinned tabs, its folders (one level, opened and closed from their row),
 * then Today's (headed only when it has tabs); New tab is the sidebar's, just
 * under the tabs, in one place (`newtab-row`). A click shows a tab; ⇧ click adds the range to
 * the selection and ❖ click (Ctrl elsewhere) toggles one; a right click
 * opens the tab's menu (`SpaceOverlays.tsx`). Pressing a tab and moving
 * drags it: to a place in the list, or onto a Space's pill to move it
 * there (with the selection, if it is in it). Escape drops nothing.
 */
import { Text, View } from "@mirinjs/metal";
import { useEffect, useRef } from "react";
import { type Platform, shortcutKey, shortcutLabel } from "../platform.ts";
import { currentSpace } from "../state/reduce.ts";
import { tabLabel } from "../state/spaces.ts";
import type { Action, BrowserState, Folder, Space, Tab } from "../state/types.ts";
import { HEIGHT, RADIUS, SHADOW, SPACE, squircle, TYPE, useTheme } from "../theme.ts";
import { dropTarget, type Geometry, pastSlop } from "./drag.ts";
import { Icon } from "./icons.tsx";
import { Favicon, IconButton, surfaceIsDark } from "./parts.tsx";

type Dispatch = (action: Action) => void;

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
  const pinned = space.tabs.filter((tab) => tab.pinned);
  const today = space.tabs.filter((tab) => !tab.pinned && tab.folder === undefined);
  const drag = state.drag;
  // The line where the dragged tab would land: before the tab at that place (counted without it).
  const rest = drag ? space.tabs.filter((tab) => tab.id !== drag.tab) : [];
  const landing = drag?.over && "index" in drag.over ? (rest[drag.over.index]?.id ?? "end") : null;
  const row = (tab: Tab, indent = 0): React.ReactElement => (
    <View key={tab.id}>
      {landing === tab.id ? <DropLine /> : null}
      <TabRow
        tab={tab}
        space={space}
        state={state}
        indent={indent}
        dispatch={dispatch}
        platform={platform}
        geometry={geometry}
      />
    </View>
  );
  return (
    <>
      {pinned.length > 0 ? <Heading text={`Pinned in ${space.name}`} /> : null}
      {pinned.map((tab) => row(tab))}
      {space.folders.map((folder) => (
        <View key={folder.id} style={{ gap: SPACE.xs }}>
          <FolderRow folder={folder} count={space.tabs.filter((tab) => tab.folder === folder.id).length} dispatch={dispatch} />
          {folder.open ? space.tabs.filter((tab) => !tab.pinned && tab.folder === folder.id).map((tab) => row(tab, 1)) : null}
        </View>
      ))}
      {today.length > 0 ? <Heading text="Today" /> : null}
      {today.map((tab) => row(tab))}
      {landing === "end" ? <DropLine /> : null}
    </>
  );
}

function Heading({ text }: { text: string }): React.ReactElement {
  const theme = useTheme();
  return (
    <View style={{ height: 24, justifyContent: "flex-end", paddingLeft: SPACE.sm, paddingBottom: SPACE.xs }}>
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

function FolderRow({ folder, count, dispatch }: { folder: Folder; count: number; dispatch: Dispatch }): React.ReactElement {
  const theme = useTheme();
  return (
    <View
      accessibilityRole="button"
      accessibilityLabel={`Folder ${folder.name}, ${count} tabs`}
      accessibilityState={{ expanded: folder.open }}
      onPress={() => dispatch({ type: "toggleFolder", folder: folder.id })}
      onContextMenu={(event) => dispatch({ type: "openFolderMenu", folder: folder.id, x: event.x, y: event.y })}
      style={{
        flexDirection: "row",
        alignItems: "center",
        gap: SPACE.sm,
        height: HEIGHT.row,
        paddingLeft: SPACE.sm,
        paddingRight: SPACE.xs,
        borderRadius: RADIUS.control,
        hoverBackgroundColor: theme.fieldHover,
      }}
    >
      <Icon name={folder.open ? "chevronDown" : "chevronRight"} size={12} color={theme.mute} />
      <Icon name="folder" size={15} color={theme.mute} />
      <View style={{ flex: 1 }}>
        <Text numberOfLines={1} style={{ fontSize: TYPE.row, color: theme.ink }}>
          {folder.name}
        </Text>
      </View>
      {count === 0 ? (
        <IconButton icon="trash" label={`Delete folder ${folder.name}`} onPress={() => dispatch({ type: "deleteFolder", folder: folder.id })} />
      ) : (
        <View style={{ paddingRight: SPACE.sm }}>
          <Text style={{ fontSize: TYPE.caption, color: theme.mute }}>{count}</Text>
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
  const active = tab.id === space.active;
  const selected = state.selected.includes(tab.id);
  const dragged = state.drag?.tab === tab.id;
  // A press that became a drag is not also a click.
  const press = useRef<{ x: number; y: number; dragging: boolean; over: string } | null>(null);
  const draggedLast = useRef(false);
  useEffect(() => () => void geometry.rows.delete(tab.id), [geometry, tab.id]);
  const toggleKey = shortcutKey(platform) === "super" ? "super" : "control";
  const ring = active ? theme.activeRing : undefined;
  return (
    <View
      accessibilityRole="tab"
      accessibilityLabel={tabLabel(tab)}
      accessibilityState={{ selected: active }}
      onLayout={(bounds) => geometry.rows.set(tab.id, bounds)}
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
          const over = dropTarget(geometry, event.x, event.y, tab.id, space.tabs.map((t) => t.id), space.id);
          const key = JSON.stringify(over);
          if (key !== held.over) {
            held.over = key;
            dispatch({ type: "dragTab", drag: { tab: tab.id, over } });
          }
          return;
        }
        press.current = null;
        if (held.dragging) dispatch({ type: "dropTab" });
      }}
      style={{
        flexDirection: "row",
        alignItems: "center",
        gap: SPACE.sm,
        height: HEIGHT.row,
        // High contrast marks the active row with a 2 px yellow inner outline (`activeRing`), the content kept in place.
        borderWidth: ring ? 2 : 0,
        borderColor: ring,
        paddingLeft: SPACE.sm + indent * SPACE.lg - (ring ? 2 : 0),
        paddingRight: SPACE.xs - (ring ? 2 : 0),
        borderRadius: RADIUS.control,
        opacity: dragged ? 0.5 : 1,
        backgroundColor: active ? theme.active : selected ? theme.accentWash : undefined,
        hoverBackgroundColor: active || selected ? undefined : theme.fieldHover,
        shadow: active && !surfaceIsDark(theme) ? SHADOW.lift : undefined,
      }}
    >
      <Favicon favicon={tab.favicon} />
      <View style={{ flex: 1 }}>
        <Text numberOfLines={1} style={{ fontSize: TYPE.row, color: active ? theme.activeInk : theme.ink }}>
          {tabLabel(tab)}
        </Text>
      </View>
      {tab.audible || tab.muted ? <SoundTile tab={tab} dispatch={dispatch} /> : null}
      {tab.pinned ? <Icon name="pin" size={12} color={theme.mute} /> : null}
      {active && !tab.pinned ? (
        <IconButton icon="close" label={`Close ${tabLabel(tab)}`} onPress={() => dispatch({ type: "close", tab: tab.id })} />
      ) : null}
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
        borderRadius: RADIUS.control,
        alignItems: "center",
        justifyContent: "center",
        hoverBackgroundColor: theme.fieldHover,
      }}
    >
      <View
        style={{
          width: 20,
          height: 20,
          borderRadius: squircle(20),
          alignItems: "center",
          justifyContent: "center",
          backgroundColor: muted ? theme.field : theme.cue,
        }}
      >
        <Icon name={muted ? "muted" : "sound"} size={12} color={muted ? theme.mute : theme.accentInk} />
      </View>
    </View>
  );
}

export function NewTab({ dispatch, platform }: { dispatch: Dispatch; platform: Platform }): React.ReactElement {
  const theme = useTheme();
  return (
    <View
      accessibilityRole="button"
      accessibilityLabel="New tab"
      onPress={() => dispatch({ type: "newTab" })}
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
