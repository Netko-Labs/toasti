/**
 * What floats over the sidebar for Spaces (`BrowserState.overlay`): a tab's
 * menu (Pin, Rename, Back to the pinned page, Favorites, Move to ›, New
 * Space with these, folders, Close), a folder's menu, the field that renames
 * a pinned tab or a folder, a Favorite's menu, the full list of Spaces (a long press or a right click
 * on the Spaces row), the sheet that makes or edits a Space, and the
 * question before one is deleted; and the menus of the Space's heading
 * (edit it, a new one, all of them, the sidebar's glass) and of the
 * Library (history and downloads). Metal surfaces, never HTML; Escape or a
 * press outside closes them (the shell's window keys).
 */
import { Text, TextInput, View } from "@mirinjs/metal";
import { useState } from "react";
import type { GlassLook } from "../glass.ts";
import { ctrlShiftLabel, type Platform, shortcutLabel, spaceKeyLabel } from "../platform.ts";
import { awayFromHome, ownerOf, rowOrder, tabLabel } from "../state/spaces.ts";
import type { Action, BrowserState, Overlay, Space } from "../state/types.ts";
import { HEIGHT, RADIUS, SHADOW, SPACE, TYPE, useTheme } from "../theme.ts";
import { Icon, type IconName } from "./icons.tsx";
import { GlassTint, Keycaps, SheetButton, SpaceMark } from "./parts.tsx";
import { useFieldKeys } from "./field-keys.ts";
import { SpaceSheet } from "./SpaceSheet.tsx";

type Dispatch = (action: Action) => void;

const MENU_WIDTH = 240;
/** A menu's inside edge (the Menus board). */
const MENU_PAD = 6;

export function SpaceOverlays({
  state,
  dispatch,
  platform,
  look,
}: {
  state: BrowserState;
  dispatch: Dispatch;
  platform: Platform;
  look: GlassLook;
}): React.ReactElement | null {
  const [size, setSize] = useState({ width: 1200, height: 800 });
  const overlay = state.overlay;
  if (!overlay) return null;
  return (
    <View
      onLayout={(bounds) => setSize((was) => (was.width === bounds.width && was.height === bounds.height ? was : bounds))}
      style={{ position: "absolute", top: 0, left: 0, right: 0, bottom: 0 }}
    >
      <Scrim dim={overlay.kind === "sheet" || overlay.kind === "confirmDelete" || overlay.kind === "history"} dispatch={dispatch} />
      <Content overlay={overlay} state={state} dispatch={dispatch} platform={platform} look={look} size={size} />
    </View>
  );
}

function Scrim({ dim, dispatch }: { dim: boolean; dispatch: Dispatch }): React.ReactElement {
  const theme = useTheme();
  return (
    <View
      accessibilityLabel="Close"
      onPress={() => dispatch({ type: "closeOverlay" })}
      style={{ position: "absolute", top: 0, left: 0, right: 0, bottom: 0, backgroundColor: dim ? theme.scrim : undefined }}
    />
  );
}

function Content({
  overlay,
  state,
  dispatch,
  platform,
  look,
  size,
}: {
  overlay: Overlay;
  state: BrowserState;
  dispatch: Dispatch;
  platform: Platform;
  look: GlassLook;
  size: { width: number; height: number };
}): React.ReactElement | null {
  switch (overlay.kind) {
    case "tabMenu":
      return <TabMenu overlay={overlay} state={state} dispatch={dispatch} platform={platform} look={look} size={size} />;
    case "pinMenu": {
      const pin = state.pins.find((p) => p.id === overlay.pin);
      if (!pin) return null;
      return (
        <Menu look={look} at={place(overlay.x, overlay.y, 1, size)} label={`${pin.title} menu`}>
          <Item icon="trash" label="Remove from Favorites" onPress={() => dispatch({ type: "unfavorite", pin: pin.id })} />
        </Menu>
      );
    }
    case "folderMenu": {
      const folder = state.spaces.flatMap((space) => space.folders).find((f) => f.id === overlay.folder);
      if (!folder) return null;
      return (
        <Menu look={look} at={place(overlay.x, overlay.y, 2, size)} label={`${folder.name} menu`}>
          <Item
            icon="edit"
            label="Rename…"
            onPress={() => dispatch({ type: "startRename", what: "folder", id: folder.id, x: overlay.x, y: overlay.y })}
          />
          <Item icon="trash" label="Delete folder" danger onPress={() => dispatch({ type: "deleteFolder", folder: folder.id })} />
        </Menu>
      );
    }
    case "spaceMenu":
      return (
        <Menu look={look} at={place(overlay.x, overlay.y, 4, size)} label={`${currentName(state)}: Space menu`}>
          <Item icon="edit" label="Edit Space…" onPress={() => dispatch({ type: "editSpace", space: state.space })} />
          <Item icon="plus" label="New Space…" detail={ctrlShiftLabel(platform, "N")} onPress={() => dispatch({ type: "newSpace" })} />
          <Item icon="squares-four" label="All Spaces" onPress={() => dispatch({ type: "openSpaces" })} />
          <Divider />
          <Item icon="palette" label="Sidebar colour and glass…" onPress={() => dispatch({ type: "customize", open: true })} />
        </Menu>
      );
    case "libraryMenu":
      return (
        <Menu
          look={look}
          at={{ left: Math.max(8, overlay.x - MENU_WIDTH), bottom: Math.max(8, size.height - overlay.y) }}
          label="Library"
        >
          <Item icon="history" label="History" detail={shortcutLabel(platform, "Y")} onPress={() => dispatch({ type: "openPanel", panel: "history" })} />
          <Item icon="download" label="Downloads" detail={shortcutLabel(platform, "J")} onPress={() => dispatch({ type: "openPanel", panel: "downloads" })} />
        </Menu>
      );
    case "rename":
      return <RenameField overlay={overlay} dispatch={dispatch} look={look} size={size} />;
    case "spaces":
      return <SpacesList state={state} dispatch={dispatch} platform={platform} look={look} />;
    case "sheet":
      return <SpaceSheet draft={overlay.draft} state={state} dispatch={dispatch} look={look} platform={platform} />;
    case "confirmDelete":
      return <ConfirmDelete space={state.spaces.find((s) => s.id === overlay.space)} dispatch={dispatch} look={look} />;
    default:
      // History and downloads: `Library.tsx`, over this layer's scrim.
      return null;
  }
}

const currentName = (state: BrowserState): string => state.spaces.find((space) => space.id === state.space)?.name ?? "Space";

/** Where a menu of `rows` opens at the pointer, kept inside the window. */
function place(x: number, y: number, rows: number, size: { width: number; height: number }): { left: number; top: number } {
  const height = rows * HEIGHT.menu + 2 * MENU_PAD + 2;
  return {
    left: Math.max(8, Math.min(x, size.width - MENU_WIDTH - 8)),
    top: Math.max(8, Math.min(y, size.height - height - 8)),
  };
}

function Menu({
  look,
  at,
  label,
  width = MENU_WIDTH,
  children,
}: {
  look: GlassLook;
  at: { left?: number; top?: number; bottom?: number };
  label: string;
  width?: number;
  children: React.ReactNode;
}): React.ReactElement {
  const theme = useTheme();
  return (
    <View
      accessibilityRole="menu"
      accessibilityLabel={label}
      occlude
      material={look.material}
      materialTint={look.materialTint}
      style={{
        position: "absolute",
        ...at,
        width,
        padding: MENU_PAD,
        borderRadius: RADIUS.menu,
        borderWidth: 1,
        borderColor: theme.popLine,
        backgroundColor: look.solid,
        shadow: SHADOW.pop,
      }}
    >
      <GlassTint color={look.tint} radius={RADIUS.menu - 1} />
      {children}
    </View>
  );
}

function Item({
  icon,
  label,
  detail,
  lead,
  danger = false,
  onPress,
}: {
  icon?: IconName;
  label: string;
  detail?: string;
  /** Drawn in the icon's place (a Space's tile). */
  lead?: React.ReactNode;
  danger?: boolean;
  onPress: () => void;
}): React.ReactElement {
  const theme = useTheme();
  const ink = danger ? theme.danger : theme.ink;
  return (
    <View
      accessibilityRole="menuitem"
      accessibilityLabel={label}
      onPress={onPress}
      style={{
        flexDirection: "row",
        alignItems: "center",
        gap: 10,
        height: HEIGHT.menu,
        paddingHorizontal: 10,
        borderRadius: RADIUS.item,
        hoverBackgroundColor: theme.panelHover,
      }}
    >
      {lead ?? (icon ? <Icon name={icon} size={16} color={danger ? theme.danger : theme.mute} /> : <View style={{ width: 16 }} />)}
      <View style={{ flex: 1 }}>
        <Text numberOfLines={1} style={{ fontSize: TYPE.row, color: ink }}>
          {label}
        </Text>
      </View>
      {detail ? <Text style={{ fontSize: TYPE.caption, color: theme.mute }}>{detail}</Text> : null}
    </View>
  );
}

function Divider(): React.ReactElement {
  const theme = useTheme();
  return <View style={{ height: 1, marginTop: 5, marginBottom: 5, marginLeft: 8, marginRight: 8, backgroundColor: theme.line }} />;
}

function TabMenu({
  overlay,
  state,
  dispatch,
  platform,
  look,
  size,
}: {
  overlay: Extract<Overlay, { kind: "tabMenu" }>;
  state: BrowserState;
  dispatch: Dispatch;
  platform: Platform;
  look: GlassLook;
  size: { width: number; height: number };
}): React.ReactElement | null {
  const owner = ownerOf(state, overlay.tab);
  const tab = owner?.tabs.find((t) => t.id === overlay.tab);
  if (!owner || !tab) return null;
  // A tab in the selection takes the selection with it.
  const tabs = state.selected.includes(tab.id) ? state.selected : [tab.id];
  const many = tabs.length > 1;
  const others = state.spaces.filter((space) => space.id !== owner.id && !space.agent);
  if (overlay.moving) {
    return (
      <Menu look={look} at={place(overlay.x, overlay.y, others.length + 1, size)} label="Move to">
        {others.map((space) => (
          <Item
            key={space.id}
            label={space.name}
            lead={<SpaceMark space={space} size={18} />}
            onPress={() => dispatch({ type: "moveTabs", tabs, space: space.id })}
          />
        ))}
        <Item icon="plus" label="New Space with these…" onPress={() => dispatch({ type: "newSpace", tabs })} />
      </Menu>
    );
  }
  const favorite = state.pins.find((pin) => pin.url === tab.url);
  const items: React.ReactElement[] = [];
  if (!many && awayFromHome(tab)) {
    items.push(
      <Item key="home" icon="back" label="Back to the pinned page" onPress={() => dispatch({ type: "backToPinned", tab: tab.id })} />,
      <Item key="here" icon="pin" label="Pin this page instead" onPress={() => dispatch({ type: "pinHere", tab: tab.id })} />,
    );
  }
  if (!many) {
    items.push(
      <Item
        key="pin"
        icon="pin"
        label={tab.pinned ? `Unpin from ${owner.name}` : `Pin in ${owner.name}`}
        onPress={() => dispatch({ type: "pinTab", tab: tab.id, pinned: !tab.pinned })}
      />,
    );
    if (tab.pinned) {
      items.push(
        <Item
          key="rename"
          icon="edit"
          label="Rename…"
          onPress={() => dispatch({ type: "startRename", what: "tab", id: tab.id, x: overlay.x, y: overlay.y })}
        />,
      );
    }
    items.push(
      favorite ? (
        <Item key="fav" icon="star" label="Remove from Favorites" onPress={() => dispatch({ type: "unfavorite", pin: favorite.id })} />
      ) : (
        <Item key="fav" icon="star" label="Add to Favorites" onPress={() => dispatch({ type: "favorite", tab: tab.id })} />
      ),
    );
  }
  items.push(
    <Item
      key="move"
      icon="move"
      label={many ? `Move ${tabs.length} tabs to` : "Move to"}
      detail={`${ctrlShiftLabel(platform, "M")}  ›`}
      onPress={() => dispatch({ type: "tabMenuMove" })}
    />,
    <Item
      key="space"
      icon="plus"
      label={many ? "New Space with these" : "New Space with this tab"}
      onPress={() => dispatch({ type: "newSpace", tabs })}
    />,
    <Item key="folder" icon="folder" label={many ? "New folder with these" : "New folder"} onPress={() => dispatch({ type: "newFolder", tabs })} />,
  );
  if (!many && tab.folder !== undefined) {
    items.push(<Item key="leave" icon="folder" label="Remove from folder" onPress={() => dispatch({ type: "leaveFolder", tab: tab.id })} />);
  }
  return (
    <Menu look={look} at={place(overlay.x, overlay.y, items.length + 1, size)} label={`${tabLabel(tab)} menu`}>
      {items}
      <Divider />
      <Item icon="close" label="Close tab" danger onPress={() => dispatch({ type: "close", tab: tab.id })} />
    </Menu>
  );
}

/** The name of a pinned tab or a folder, typed in place: Return saves it, Escape leaves it. */
function RenameField({
  overlay,
  dispatch,
  look,
  size,
}: {
  overlay: Extract<Overlay, { kind: "rename" }>;
  dispatch: Dispatch;
  look: GlassLook;
  size: { width: number; height: number };
}): React.ReactElement {
  const theme = useTheme();
  const fieldKeys = useFieldKeys();
  return (
    <Menu look={look} at={place(overlay.x, overlay.y, 1, size)} label={overlay.what === "tab" ? "Rename tab" : "Rename folder"}>
      <View style={{ paddingHorizontal: SPACE.xs }}>
        <TextInput
          value={overlay.text}
          autoFocus
          placeholder={overlay.what === "tab" ? "The page's title" : "Folder name"}
          onChangeText={(text) => dispatch({ type: "renameText", text })}
          onSubmitEditing={() => dispatch({ type: "saveRename" })}
          onKeyPress={fieldKeys}
          style={{
            height: HEIGHT.row,
            fontSize: TYPE.row,
            color: theme.ink,
            placeholderColor: theme.mute,
            backgroundColor: theme.field,
            paddingLeft: SPACE.sm,
            paddingRight: SPACE.sm,
            borderRadius: RADIUS.control,
            borderColor: theme.line,
            focusBorderColor: theme.focus,
          }}
        />
      </View>
    </Menu>
  );
}

/**
 * All Spaces (the SpacesAll board): yours in the track's order, each with
 * its icon in its colour, its tabs and pinned tabs counted, a check on the
 * one showing and its key; then, after a line, the agents'. The header's
 * pencil edits the Space showing and its + makes a new one. No reorder by
 * drag: Spaces have no order to change yet (the track keeps the saved one).
 */
function SpacesList({
  state,
  dispatch,
  platform,
  look,
}: {
  state: BrowserState;
  dispatch: Dispatch;
  platform: Platform;
  look: GlassLook;
}): React.ReactElement {
  const theme = useTheme();
  const row = rowOrder(state);
  const yours = row.filter((space) => !space.agent);
  const agents = row.filter((space) => space.agent);
  const current = state.spaces.find((space) => space.id === state.space);
  const entry = (space: Space, index: number | null): React.ReactElement => {
    const on = space.id === state.space;
    const pinned = space.tabs.filter((tab) => tab.pinned).length;
    const note = space.agent
      ? "Where agents work, apart from yours"
      : `${count(space.tabs.length, "tab")}${pinned > 0 ? ` · ${pinned} pinned` : ""}`;
    return (
      <View
        key={space.id}
        accessibilityRole="menuitem"
        accessibilityLabel={`${space.name}, ${note}${on ? ", showing" : ""}`}
        onPress={() => dispatch({ type: "switchSpace", space: space.id })}
        onContextMenu={space.agent ? undefined : () => dispatch({ type: "editSpace", space: space.id })}
        style={{
          flexDirection: "row",
          alignItems: "center",
          height: 48,
          gap: SPACE.md,
          paddingLeft: SPACE.md,
          paddingRight: 10,
          borderRadius: 24,
          backgroundColor: on ? theme.panelHover : undefined,
          hoverBackgroundColor: on ? undefined : theme.panelHover,
        }}
      >
        <SpaceMark space={space} size={22} />
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text numberOfLines={1} style={{ fontSize: 14, fontWeight: "semibold", color: theme.ink }}>
            {space.name}
          </Text>
          <Text numberOfLines={1} style={{ fontSize: TYPE.caption, color: theme.mute }}>
            {note}
          </Text>
        </View>
        {on ? <Icon name="check" size={15} color={theme.accentInk} weight="bold" /> : null}
        {index !== null && index < 9 ? <Keycaps label={spaceKeyLabel(platform, index + 1)} /> : null}
      </View>
    );
  };
  return (
    <View
      accessibilityRole="menu"
      accessibilityLabel="All Spaces"
      occlude
      material={look.material}
      materialTint={look.materialTint}
      style={{
        position: "absolute",
        // Over the track, on the sidebar's side.
        ...(state.prefs.sidebarSide === "right" ? { right: 12 } : { left: 12 }),
        bottom: 62,
        width: 332,
        padding: SPACE.sm,
        borderRadius: RADIUS.sheet,
        borderWidth: 1,
        borderColor: theme.popLine,
        backgroundColor: look.solid,
        shadow: SHADOW.sheet,
      }}
    >
      <GlassTint color={look.tint} radius={RADIUS.sheet - 1} />
      <View style={{ flexDirection: "row", alignItems: "center", height: 40, paddingLeft: SPACE.md, paddingRight: SPACE.xs, gap: SPACE.xs }}>
        <View style={{ flex: 1 }}>
          <Text style={{ fontSize: 17, fontWeight: "semibold", color: theme.ink }}>Spaces</Text>
        </View>
        {current && !current.agent ? (
          <HeaderButton icon="edit" label={`Edit ${current.name}`} onPress={() => dispatch({ type: "editSpace", space: current.id })} />
        ) : null}
        <HeaderButton icon="plus" label={`New Space (${ctrlShiftLabel(platform, "N")})`} onPress={() => dispatch({ type: "newSpace" })} />
      </View>
      {yours.map((space, index) => entry(space, index))}
      {agents.length > 0 ? (
        <>
          <View style={{ height: 1, backgroundColor: theme.line, marginTop: 6, marginBottom: 6, marginLeft: SPACE.md, marginRight: SPACE.md }} />
          {agents.map((space) => entry(space, null))}
        </>
      ) : null}
    </View>
  );
}

function count(n: number, word: string): string {
  return `${n} ${word}${n === 1 ? "" : "s"}`;
}

function HeaderButton({ icon, label, onPress }: { icon: IconName; label: string; onPress: () => void }): React.ReactElement {
  const theme = useTheme();
  return (
    <View
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      style={{
        width: 30,
        height: 30,
        flexShrink: 0,
        borderRadius: 15,
        alignItems: "center",
        justifyContent: "center",
        hoverBackgroundColor: theme.panelHover,
      }}
    >
      <Icon name={icon} size={17} color={theme.mute} />
    </View>
  );
}

function ConfirmDelete({ space, dispatch, look }: { space: Space | undefined; dispatch: Dispatch; look: GlassLook }): React.ReactElement | null {
  const theme = useTheme();
  if (!space) return null;
  const count = space.tabs.length;
  return (
    <View style={{ position: "absolute", top: 0, left: 0, right: 0, bottom: 0, alignItems: "center", justifyContent: "center" }}>
      <View
        accessibilityRole="dialog"
        accessibilityLabel={`Delete ${space.name}?`}
        occlude
        material={look.material}
        materialTint={look.materialTint}
        style={{
          width: 340,
          padding: SPACE.xl,
          gap: SPACE.md,
          borderRadius: RADIUS.sheet,
          borderWidth: 1,
          borderColor: theme.popLine,
          backgroundColor: look.solid,
          shadow: SHADOW.sheet,
        }}
      >
        <GlassTint color={look.tint} radius={RADIUS.sheet - 1} />
        <Text style={{ fontSize: TYPE.sheet, fontWeight: "semibold", fontFamily: "display", color: theme.ink }}>{`Delete “${space.name}”?`}</Text>
        <Text style={{ fontSize: TYPE.body, color: theme.mute }}>
          {count === 0
            ? "It has no tabs."
            : `Its ${count === 1 ? "tab goes" : `${count} tabs go`} to Cleaned up, where the command bar can open ${count === 1 ? "it" : "them"} again.`}
        </Text>
        <View style={{ flexDirection: "row", justifyContent: "flex-end", gap: SPACE.sm, marginTop: SPACE.sm }}>
          <SheetButton label="Cancel" onPress={() => dispatch({ type: "editSpace", space: space.id })} />
          <SheetButton label="Delete" kind="danger" onPress={() => dispatch({ type: "deleteSpace", space: space.id })} />
        </View>
      </View>
    </View>
  );
}
