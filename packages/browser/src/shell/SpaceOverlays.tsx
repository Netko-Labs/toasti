/**
 * What floats over the sidebar for Spaces (`BrowserState.overlay`): a tab's
 * menu (Pin, Rename, Back to the pinned page, Favorites, Move to ›, New
 * Space with these, folders and Move to folder ›, Close), a folder's menu, the field that renames
 * a pinned tab or a folder, a Favorite's menu, the full list of Spaces (a long press or a right click
 * on the Spaces row), the sheet that makes or edits a Space, and the
 * question before one is deleted; and the menus of the selected Space in the footer
 * (edit it, a new one, all of them, the sidebar's glass), of the
 * Library (bookmarks, history and downloads), of the sidebar's empty places and of
 * the address (the Menus board). Metal surfaces, never HTML; Escape or a
 * press outside closes them (the shell's window keys).
 */
// conventions: >300 lines — every menu over the sidebar and the frame they share; split when next touched
import { type Bounds, Text, TextInput, View } from "@mirinjs/metal";
import { useRef, useState } from "react";
import type { GlassLook } from "../glass.ts";
import { ctrlShiftLabel, type Platform, shiftShortcutLabel, shortcutLabel, spaceKeyLabel } from "../platform.ts";
import { cleanLink } from "../state/clean-link.ts";
import { engineId } from "../state/engine-tabs.ts";
import { otherTabs, tabsBelow } from "../state/menus.ts";
import { MAX_PANES, panesOf, splitCandidates, splitTheseActions, splitWithActions, splitWithChoices } from "../state/panes.ts";
import { activeTab } from "../state/reduce.ts";
import { EDGE, type Box, type PlaceOptions, point, type Size } from "../state/place.ts";
import { hasSiteControls } from "../state/site.ts";
import { awayFromHome, favoriteOf } from "../state/favorites.ts";
import { folderTargets, ownerOf, rowOrder, tabLabel } from "../state/spaces.ts";
import type { Action, BrowserState, Overlay, Space } from "../state/types.ts";
import { HEIGHT, RADIUS, SHADOW, SPACE, TYPE, useTheme } from "../theme.ts";
import { Icon, type IconName } from "./icons.tsx";
import { useCopy } from "./clipboard.ts";
import { Favicon, GlassTint, Keycaps, SheetButton, SpaceMark } from "./parts.tsx";
import { useFieldKeys } from "./field-keys.ts";
import { ExtensionAdded } from "./ExtensionAdded.tsx";
import { ExtensionMenus } from "./ExtensionMenus.tsx";
import { LibraryMenus } from "./LibraryMenus.tsx";
import { FolderIconSheet, FolderMark } from "./FolderIcon.tsx";
import { SpaceSheet } from "./SpaceSheet.tsx";
import { MenuFrame, useFrame, useMenuFrame, useMenuRow } from "./menu-hands.tsx";
import { CHOOSE_ON_RELEASE, PASS_RIGHT_PRESS } from "./presses.ts";
import { PlacedContent, usePlaced } from "./placed.tsx";

type Dispatch = (action: Action) => void;

export const MENU_WIDTH = 240;
/** A menu's inside edge (the Menus board). */
const MENU_PAD = 6;

export function SpaceOverlays({
  state,
  dispatch,
  platform,
  look,
  features = null,
}: {
  state: BrowserState;
  dispatch: Dispatch;
  platform: Platform;
  look: GlassLook;
  /** What Chrome can do (its hello); null without Chrome. */
  features?: ReadonlySet<string> | null;
}): React.ReactElement | null {
  const [size, setSize] = useState({ width: 1200, height: 800 });
  const overlay = state.overlay;
  if (!overlay) return null;
  return (
    <View
      onLayout={(bounds) => setSize((was) => (was.width === bounds.width && was.height === bounds.height ? was : bounds))}
      style={{ position: "absolute", top: 0, left: 0, right: 0, bottom: 0 }}
    >
      <Scrim dim={overlay.kind === "sheet" ? "faint" : overlay.kind === "folderIcon" || overlay.kind === "confirmDelete" ? "full" : null} dispatch={dispatch} />
      <Content overlay={overlay} state={state} dispatch={dispatch} platform={platform} look={look} size={size} features={features} />
    </View>
  );
}

/** Under the Space sheet: the window behind it previews the colours being picked. */
const FAINT_SCRIM = "#00000033";

/**
 * Under a menu, a popover or a sheet, the whole window: a press there with either button puts it
 * away, and a left one reaches nothing under it (a page never hears the click that closed a menu).
 * Under a menu or a popover (not a sheet), a right press goes on to what is under it once it has
 * gone, so it opens the menu there (`presses.ts`).
 */
function Scrim({ dim, dispatch }: { dim: "full" | "faint" | null; dispatch: Dispatch }): React.ReactElement {
  const theme = useTheme();
  const close = (): void => dispatch({ type: "closeOverlay" });
  return (
    <View
      accessibilityLabel="Close"
      occlude
      onPress={close}
      onContextMenu={close}
      {...(dim ? {} : PASS_RIGHT_PRESS)}
      style={{ position: "absolute", top: 0, left: 0, right: 0, bottom: 0, backgroundColor: dim === "full" ? theme.scrim : dim === "faint" ? FAINT_SCRIM : undefined }}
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
  features,
}: {
  overlay: Overlay;
  state: BrowserState;
  dispatch: Dispatch;
  platform: Platform;
  look: GlassLook;
  size: { width: number; height: number };
  features: ReadonlySet<string> | null;
}): React.ReactElement | null {
  switch (overlay.kind) {
    case "tabMenu":
      return <TabMenu overlay={overlay} state={state} dispatch={dispatch} platform={platform} look={look} size={size} features={features} />;
    case "sidebarMenu":
      return <SidebarMenu overlay={overlay} state={state} dispatch={dispatch} platform={platform} look={look} size={size} />;
    case "addressMenu":
      return <AddressMenu overlay={overlay} state={state} dispatch={dispatch} platform={platform} look={look} size={size} />;
    case "pinMenu": {
      const pin = state.pins.find((p) => p.id === overlay.pin);
      if (!pin) return null;
      return (
        <Menu look={look} at={place(overlay.x, overlay.y, 1, size)} label={`${pin.title} menu`}>
          <Item icon="trash" label="Remove from Favorites" onPress={() => dispatch({ type: "unfavorite", pin: pin.id })} />
        </Menu>
      );
    }
    case "folderIcon":
    case "folderMenu": {
      const folder = state.spaces.find((space) => space.id === state.space)?.folders.find((f) => f.id === overlay.folder);
      if (!folder) return null;
      if (overlay.kind === "folderIcon") return <FolderIconSheet key={folder.id} folder={folder} dispatch={dispatch} height={size.height} />;
      return (
        <Menu look={look} at={place(overlay.x, overlay.y, 3, size)} label={`${folder.name} menu`}>
          <Item
            icon="edit"
            label="Rename…"
            onPress={() => dispatch({ type: "startRename", what: "folder", id: folder.id, x: overlay.x, y: overlay.y })}
          />
          <Item
            lead={<FolderMark icon={folder.icon} size={18} />}
            label="Change icon…"
            onPress={() => dispatch({ type: "editFolderIcon", folder: folder.id })}
          />
          <Item icon="trash" label="Delete folder" danger onPress={() => dispatch({ type: "deleteFolder", folder: folder.id })} />
        </Menu>
      );
    }
    case "spaceMenu": {
      // Keep the menu directly over the track on either side of the window.
      const x = Math.min(overlay.x, size.width - MENU_WIDTH - EDGE);
      return (
        <Menu look={look} at={place(x, overlay.y, 4, size)} label={`${currentName(state)}: Space menu`}>
          <Item icon="edit" label="Edit Space…" onPress={() => dispatch({ type: "editSpace", space: state.space })} />
          <Item icon="plus" label="New Space…" detail={ctrlShiftLabel(platform, "N")} onPress={() => dispatch({ type: "newSpace" })} />
          <Item icon="squares-four" label="All Spaces" onPress={() => dispatch({ type: "openSpaces" })} />
          <Divider />
          <Item icon="palette" label="Sidebar colour and glass…" onPress={() => dispatch({ type: "customize", open: true, scope: "space" })} />
        </Menu>
      );
    }
    case "libraryMenu":
      return (
        <Menu
          look={look}
          at={place(overlay.x - MENU_WIDTH, overlay.y, state.readingList ? 4 : 3, size)}
          label="Library"
        >
          <Item icon="bookmark" label="Bookmarks" detail={shiftShortcutLabel(platform, "O")} onPress={() => dispatch({ type: "openPage", page: "library" })} />
          {state.readingList ? <Item icon="clock" label="Read later" onPress={() => dispatch({ type: "openPage", page: "library", section: "readLater" })} /> : null}
          <Item icon="history" label="History" detail={shortcutLabel(platform, "Y")} onPress={() => dispatch({ type: "openPage", page: "history" })} />
          <Item icon="download" label="Downloads" detail={shortcutLabel(platform, "J")} onPress={() => dispatch({ type: "openPage", page: "downloads" })} />
        </Menu>
      );
    case "rename":
      return <RenameField overlay={overlay} dispatch={dispatch} look={look} size={size} />;
    case "spaces":
      return <SpacesList state={state} dispatch={dispatch} platform={platform} look={look} />;
    case "sheet":
      return <SpaceSheet draft={overlay.draft} state={state} dispatch={dispatch} height={size.height} platform={platform} />;
    case "bookmarked":
    case "bookmarkMenu":
    case "readingMenu":
      return <LibraryMenus overlay={overlay} state={state} dispatch={dispatch} look={look} size={size} />;
    case "extensionMenu":
      return <ExtensionMenus overlay={overlay} state={state} dispatch={dispatch} look={look} size={size} />;
    case "extensionAdded":
      return <ExtensionAdded overlay={overlay} state={state} dispatch={dispatch} look={look} size={size} />;
    case "confirmDelete":
      return <ConfirmDelete space={state.spaces.find((s) => s.id === overlay.space)} dispatch={dispatch} look={look} />;
    default:
      return null;
  }
}

const currentName = (state: BrowserState): string => state.spaces.find((space) => space.id === state.space)?.name ?? "Space";

/** A menu at a point in a window of `bounds`: placed when it is drawn and measured (`state/place.ts`). */
export interface Spot {
  anchor: Box;
  bounds: Size;
  /** About how many rows it has, for its first place before it is measured. */
  rows: number;
  /** Beside its anchor (a submenu by its row), not under it. */
  options?: PlaceOptions;
}

/** How far a card about something just done keeps from the window's corner. */
const CARD_INSET = 12;

/** Such a card's place: the window's top corner away from the sidebar. */
export function cardCorner(state: BrowserState, size: Size, width: number): { left: number; top: number } {
  return { left: state.prefs.sidebarSide === "right" ? CARD_INSET : Math.max(CARD_INSET, size.width - width - CARD_INSET), top: CARD_INSET };
}

/** What a menu frame adds round its rows: its inside edge and border, both sides. */
const MENU_CHROME = 2 * MENU_PAD + 2;

/** Where a menu of about `rows` opens at the pointer: it flips, slides and scrolls to stay inside the window. */
export function place(x: number, y: number, rows: number, size: Size): Spot {
  return { anchor: point(x, y), bounds: size, rows };
}

/** Where a submenu of about `rows` opens beside its row (drawn at `row`): its first row by it, on the side with room. */
export function beside(row: Bounds, rows: number, size: Size): Spot {
  const edge = MENU_PAD + 1;
  return { anchor: { x: row.x - edge, y: row.y - edge, width: row.width + 2 * edge, height: row.height }, bounds: size, rows, options: { side: "beside", gap: 2 } };
}

/**
 * A menu's card with its rows (`Item`), which the keys and the pointer share (`menu-hands.tsx`):
 * Escape is the window's (it closes the overlay), unless it is a submenu (`back`).
 */
export function Menu({
  look,
  at,
  label,
  width = MENU_WIDTH,
  back,
  first = false,
  closeSub,
  after,
  children,
}: {
  look: GlassLook;
  /** A point to open at (`place`), beside a row (`beside`), or a fixed place (a card pinned to the window). */
  at: Spot | { left?: number; top?: number; bottom?: number };
  label: string;
  width?: number;
  /** It is a submenu: ← and Escape close it, back to the menu it came from. */
  back?: () => void;
  /** It opens with its first row highlighted (the keys opened it). */
  first?: boolean;
  /** Close its submenu (`after`) when the keys or the pointer move off its row. */
  closeSub?: () => void;
  /** Its submenu, drawn after it. */
  after?: React.ReactNode;
  children: React.ReactNode;
}): React.ReactElement {
  const theme = useTheme();
  const parent = useFrame();
  const frame = useMenuFrame({ ...(back ? { back } : {}), ...(closeSub ? { closeSub } : {}), first });
  const spot = "anchor" in at ? at : null;
  const placed = usePlaced(
    spot?.anchor ?? point(0, 0),
    { width, height: (spot?.rows ?? 0) * HEIGHT.menu + MENU_CHROME },
    spot?.bounds ?? { width: Number.MAX_SAFE_INTEGER, height: Number.MAX_SAFE_INTEGER },
    MENU_CHROME,
    spot?.options,
  );
  const position = spot ? { left: placed.at.left, top: placed.at.top } : at;
  return (
    <MenuFrame value={frame}>
      <View
        accessibilityRole="menu"
        accessibilityLabel={label}
        // A submenu with the pointer in it stays open.
        {...(back && parent ? { onHoverChange: (hovered: boolean) => (hovered ? parent.stay() : undefined) } : {})}
        occlude
        material={look.material}
        materialTint={look.materialTint}
        style={{
          position: "absolute",
          ...position,
          width: spot ? placed.at.width : width,
          padding: MENU_PAD,
          borderRadius: RADIUS.menu,
          borderWidth: 1,
          borderColor: theme.popLine,
          backgroundColor: look.solid,
          shadow: SHADOW.pop,
        }}
      >
        <GlassTint color={look.tint} radius={RADIUS.menu - 1} />
        {spot ? (
          <PlacedContent inner={placed.inner} onContent={placed.onContent}>
            {children}
          </PlacedContent>
        ) : (
          children
        )}
      </View>
      {after}
    </MenuFrame>
  );
}

export function Item({
  icon,
  label,
  detail,
  lead,
  danger = false,
  checked,
  onPress,
  open,
  expanded = false,
  onBox,
}: {
  /** It opens a submenu beside it instead (`keys`: the keys opened it); a chevron shows. */
  open?: (keys: boolean) => void;
  /** Its submenu is open. */
  expanded?: boolean;
  /** Where it was drawn, in window pixels (its submenu opens beside it). */
  onBox?: (bounds: Bounds) => void;
  icon?: IconName;
  label: string;
  detail?: string;
  /** A setting's item: a check while it is on. */
  checked?: boolean;
  /** Drawn in the icon's place (a Space's tile). */
  lead?: React.ReactNode;
  danger?: boolean;
  onPress?: () => void;
}): React.ReactElement {
  const theme = useTheme();
  const ink = danger ? theme.danger : theme.ink;
  const hands = useMenuRow({ label, enabled: true, ...(onPress ? { choose: onPress } : {}), ...(open ? { open } : {}), expanded });
  return (
    <View
      accessibilityRole={checked === undefined ? "menuitem" : "menuitemcheckbox"}
      accessibilityLabel={label}
      accessibilityState={{ ...(checked === undefined ? {} : { checked }), ...(open ? { expanded } : {}) }}
      onPress={onPress ?? (open ? () => open(false) : undefined)}
      {...CHOOSE_ON_RELEASE}
      onHoverChange={hands.onHoverChange}
      onLayout={(bounds) => {
        hands.onLayout(bounds);
        onBox?.(bounds);
      }}
      style={{
        flexDirection: "row",
        alignItems: "center",
        gap: 10,
        height: HEIGHT.menu,
        paddingHorizontal: 10,
        borderRadius: RADIUS.item,
        backgroundColor: hands.active || expanded ? theme.panelHover : undefined,
      }}
    >
      {lead ?? (icon ? <Icon name={icon} size={16} color={danger ? theme.danger : theme.mute} /> : <View style={{ width: 16 }} />)}
      <View style={{ flex: 1 }}>
        <Text numberOfLines={1} style={{ fontSize: TYPE.row, color: ink }}>
          {label}
        </Text>
      </View>
      {checked ? <Icon name="check" size={14} color={theme.accentInk} weight="bold" /> : null}
      {detail ? <Text style={{ fontSize: TYPE.caption, color: theme.mute }}>{detail}</Text> : null}
      {open ? <Icon name="chevronRight" size={14} color={theme.mute} /> : null}
    </View>
  );
}

export function Divider(): React.ReactElement {
  const theme = useTheme();
  return <View accessibilityRole="separator" style={{ height: 1, marginTop: 5, marginBottom: 5, marginLeft: 8, marginRight: 8, backgroundColor: theme.line }} />;
}

function TabMenu({
  overlay,
  state,
  dispatch,
  platform,
  look,
  size,
  features,
}: {
  overlay: Extract<Overlay, { kind: "tabMenu" }>;
  state: BrowserState;
  dispatch: Dispatch;
  platform: Platform;
  look: GlassLook;
  size: { width: number; height: number };
  features: ReadonlySet<string> | null;
}): React.ReactElement | null {
  const copy = useCopy();
  const rowsAt = useRef(new Map<string, Bounds>());
  const [keysOpened, setKeysOpened] = useState(false);
  const owner = ownerOf(state, overlay.tab);
  const tab = owner?.tabs.find((t) => t.id === overlay.tab);
  if (!owner || !tab) return null;
  // A tab in the selection takes the selection with it.
  const tabs = state.selected.includes(tab.id) ? state.selected : [tab.id];
  const many = tabs.length > 1;
  const others = state.spaces.filter((space) => space.id !== owner.id && !space.agent);
  const folders = folderTargets(owner, tabs);
  const shownTab = activeTab(state);
  // "Move to ›", "Move to folder ›" and "Split with ›" open beside their rows (`beside`): which is
  // open is the overlay's, where its row was drawn and whether the keys opened it are here.
  const opener = (key: string, action: Action) => ({
    open: (keys: boolean) => {
      setKeysOpened(keys);
      dispatch(action);
    },
    onBox: (box: Bounds) => {
      rowsAt.current.set(key, box);
    },
  });
  const back = (): void => dispatch({ type: "tabMenuBack" });
  const subAt = (key: string, rows: number) => {
    const row = rowsAt.current.get(key);
    return row ? beside(row, rows, size) : place(overlay.x, overlay.y, rows, size);
  };
  let sub: React.ReactElement | null = null;
  if (overlay.moving) {
    sub = (
      <Menu look={look} at={subAt("move", others.length + 1)} label="Move to" back={back} first={keysOpened}>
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
  } else if (overlay.folders) {
    sub = (
      <Menu look={look} at={subAt("toFolder", Math.max(1, folders.length))} label="Move to folder" back={back} first={keysOpened}>
        {folders.map((folder) => (
          <Item key={folder.id} lead={<FolderMark icon={folder.icon} size={18} />} label={folder.name} onPress={() => dispatch({ type: "moveToFolder", tabs, folder: folder.id })} />
        ))}
      </Menu>
    );
  } else if (overlay.splitting) {
    const choices = owner.id === state.space ? splitWithChoices(owner, tab, shownTab, state.engine) : [];
    sub = (
      <Menu look={look} at={subAt("splitWith", Math.max(1, choices.length))} label="Split with" back={back} first={keysOpened}>
        {choices.map((other) => (
          <Item
            key={other.id}
            label={tabLabel(other)}
            detail={other.id === shownTab?.id ? "Shown now" : undefined}
            lead={<Favicon favicon={other.favicon} size={16} />}
            onPress={() => {
              for (const action of splitWithActions(tab.id, other.id, shownTab?.id ?? null)) dispatch(action);
            }}
          />
        ))}
      </Menu>
    );
  }
  const own = favoriteOf(tab, state.pins);
  const favorite = own ?? state.pins.find((pin) => pin.url === tab.url);
  const items: React.ReactElement[] = [];
  if (!many && awayFromHome(tab, state.pins)) {
    items.push(
      <Item key="home" icon="back" label={own ? "Back to the Favorite's page" : "Back to the pinned page"} onPress={() => dispatch({ type: "backToPinned", tab: tab.id })} />,
      <Item key="here" icon={own ? "star" : "pin"} label={own ? "Use this page instead" : "Pin this page instead"} onPress={() => dispatch({ type: "pinHere", tab: tab.id })} />,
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
  if (folders.length > 0) {
    items.push(<Item key="toFolder" icon="folder" label="Move to folder" expanded={overlay.folders === true} {...opener("toFolder", { type: "tabMenuFolder" })} />);
  }
  items.push(
    <Item
      key="move"
      icon="move"
      label={many ? `Move ${tabs.length} tabs to` : "Move to"}
      detail={ctrlShiftLabel(platform, "M")}
      expanded={overlay.moving}
      {...opener("move", { type: "tabMenuMove" })}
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
  // What Chrome does to its own tabs, as its hello says it can (docs/bridge.md).
  const chrome = !many && engineId(tab.id) !== null;
  const can = (feature: string): boolean => chrome && features?.has(feature) === true;
  const shown = shownTab?.id === tab.id;
  const page: React.ReactElement[] = [];
  if (!many && /^https?:/.test(tab.url)) {
    page.push(
      <Item
        key="clean"
        icon="link"
        label="Copy clean link"
        onPress={() => {
          copy(cleanLink(tab.url));
          dispatch({ type: "closeOverlay" });
        }}
      />,
    );
  }
  // Split view: "Split with ›" another tab, a tab beside a split already there, out of the split
  // again, or the split undone; a few selected tabs side by side.
  if (owner.id === state.space) {
    const { panes } = panesOf(owner);
    if (many) {
      const these = splitTheseActions(owner, tabs, state.engine);
      if (these.length > 0) {
        page.push(
          <Item
            key="splitThese"
            icon="split"
            label={`Split these ${tabs.length}`}
            onPress={() => {
              for (const action of these) dispatch(action);
            }}
          />,
        );
      }
    } else if (tab.pane?.role === "pane") {
      page.push(<Item key="unsplit" icon="split" label="Remove from split" onPress={() => dispatch({ type: "unsplit", tabs: [tab.id] })} />);
    } else if (!shown && panes.length > 0 && panes.length < MAX_PANES - 1 && splitCandidates(owner, shownTab, state.engine).some((t) => t.id === tab.id)) {
      page.push(<Item key="split" icon="split" label="Open in split" onPress={() => dispatch({ type: "splitWith", tab: tab.id })} />);
    }
    if (!many && splitWithChoices(owner, tab, shownTab, state.engine).length > 0) {
      page.push(<Item key="splitWith" icon="split" label="Split with" expanded={overlay.splitting === true} {...opener("splitWith", { type: "tabMenuSplit" })} />);
    }
    if (!many && shown && panes.length > 0) {
      page.push(<Item key="unsplit" icon="split" label="Unsplit" onPress={() => dispatch({ type: "unsplit", tabs: panes.map((t) => t.id) })} />);
    }
  }
  if (can("duplicate")) page.push(<Item key="dup" icon="copy" label="Duplicate" onPress={() => dispatch({ type: "duplicateTab", tab: tab.id })} />);
  if (can("mute")) {
    page.push(
      <Item
        key="mute"
        icon={tab.muted ? "sound" : "muted"}
        label={tab.muted ? "Unmute tab" : "Mute tab"}
        onPress={() => dispatch({ type: "mute", tab: tab.id, muted: !tab.muted })}
      />,
    );
  }
  // Chrome won't put the tab it shows to sleep, and a sleeping one is asleep already.
  if (can("sleep") && !shown && tab.sleep !== "discarded" && !tab.audible) {
    page.push(<Item key="sleep" icon="moon" label="Sleep" detail="Frees memory" onPress={() => dispatch({ type: "sleepTabs", tabs: [tab.id] })} />);
  }
  const below = many ? [] : tabsBelow(owner.tabs, tab.id);
  const rest = many ? [] : otherTabs(owner.tabs, tab.id);
  const closeAll = (ids: readonly { id: string }[]) => () => {
    for (const t of ids) dispatch({ type: "close", tab: t.id });
  };
  const rows = items.length + page.length + 1 + (below.length > 0 ? 1 : 0) + (rest.length > 0 ? 1 : 0);
  return (
    <Menu
      look={look}
      at={place(overlay.x, overlay.y, rows + (page.length > 0 ? 1 : 0), size)}
      label={`${tabLabel(tab)} menu`}
      closeSub={back}
      after={sub}
    >
      {items}
      {page.length > 0 ? <Divider /> : null}
      {page}
      <Divider />
      <Item
        icon="close"
        label={many ? `Close ${tabs.length} tabs` : "Close tab"}
        detail={shown && !many ? shortcutLabel(platform, "W") : undefined}
        danger
        onPress={() => (many ? closeAll(tabs.map((id) => ({ id })))() : dispatch({ type: "close", tab: tab.id }))}
      />
      {below.length > 0 ? <Item icon="arrow-line-down" label="Close tabs below" danger onPress={closeAll(below)} /> : null}
      {rest.length > 0 ? <Item icon="trash" label="Close other tabs" danger onPress={closeAll(rest)} /> : null}
    </Menu>
  );
}

/** A right click on the sidebar's empty places: new things, and how the sidebar sits. */
function SidebarMenu({
  overlay,
  state,
  dispatch,
  platform,
  look,
  size,
}: {
  overlay: Extract<Overlay, { kind: "sidebarMenu" }>;
  state: BrowserState;
  dispatch: Dispatch;
  platform: Platform;
  look: GlassLook;
  size: { width: number; height: number };
}): React.ReactElement {
  const right = state.prefs.sidebarSide === "right";
  return (
    <Menu look={look} at={place(overlay.x, overlay.y, 9, size)} label="Sidebar menu">
      <Item icon="plus" label="New tab" detail={shortcutLabel(platform, "T")} onPress={() => dispatch({ type: "newTab" })} />
      <Item icon="folder-plus" label="New folder" onPress={() => dispatch({ type: "newFolder", tabs: [] })} />
      <Item icon="squares-four" label="New Space…" detail={ctrlShiftLabel(platform, "N")} onPress={() => dispatch({ type: "newSpace" })} />
      <Divider />
      <Item
        icon="sidebarRight"
        label="Sidebar on the right"
        checked={right}
        onPress={() => dispatch({ type: "setPrefs", prefs: { sidebarSide: right ? "left" : "right" } })}
      />
      <Item
        icon="arrows-out"
        label={state.sidebar === "pinned" ? "Hide the sidebar" : "Keep the sidebar"}
        detail={shortcutLabel(platform, "S")}
        onPress={() => dispatch({ type: "toggleSidebar" })}
      />
      <Item icon="eye" label="Zen mode" detail="Only the page" onPress={() => dispatch({ type: "zen", on: true })} />
      <Divider />
      <Item icon="palette" label="Sidebar colour and glass…" onPress={() => dispatch({ type: "customize", open: true, scope: "space" })} />
    </Menu>
  );
}

/** A right click on the address: its links, and the site's controls. */
function AddressMenu({
  overlay,
  state,
  dispatch,
  platform,
  look,
  size,
}: {
  overlay: Extract<Overlay, { kind: "addressMenu" }>;
  state: BrowserState;
  dispatch: Dispatch;
  platform: Platform;
  look: GlassLook;
  size: { width: number; height: number };
}): React.ReactElement | null {
  const copy = useCopy();
  const tab = activeTab(state);
  if (!tab) return null;
  const copyable = /^(https?|file):/.test(tab.url);
  const controls = hasSiteControls(tab);
  const copying = (text: string) => () => {
    copy(text);
    dispatch({ type: "closeOverlay" });
  };
  return (
    <Menu look={look} at={place(overlay.x, overlay.y, 5, size)} label="Address menu">
      {copyable ? <Item icon="link" label="Copy clean link" onPress={copying(cleanLink(tab.url))} /> : null}
      {copyable ? <Item icon="copy" label="Copy full link" onPress={copying(tab.url)} /> : null}
      <Item icon="edit" label="Edit the address" detail={shortcutLabel(platform, "L")} onPress={() => dispatch({ type: "openCommand", newTab: false, address: true })} />
      {controls ? <Divider /> : null}
      {controls ? (
        <Item icon="sliders" label="Site controls…" onPress={() => dispatch({ type: "openMenu", menu: "siteControls", x: overlay.x, y: overlay.y })} />
      ) : null}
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
  // Its rows take the keys and the pointer as a menu's do (`menu-hands.tsx`); Escape is the window's.
  const frame = useMenuFrame({});
  const entry = (space: Space, index: number | null): React.ReactElement => (
    <SpaceEntry key={space.id} space={space} index={index} on={space.id === state.space} dispatch={dispatch} platform={platform} />
  );
  return (
    <MenuFrame value={frame}>
      <SpacesCard state={state} dispatch={dispatch} platform={platform} look={look} current={current}>
        {yours.map((space, index) => entry(space, index))}
        {agents.length > 0 ? (
          <>
            <View style={{ height: 1, backgroundColor: theme.line, marginTop: 6, marginBottom: 6, marginLeft: SPACE.md, marginRight: SPACE.md }} />
            {agents.map((space) => entry(space, null))}
          </>
        ) : null}
      </SpacesCard>
    </MenuFrame>
  );
}

/** A Space in All Spaces: its icon, name and counts, a check on the one showing, and its key. */
function SpaceEntry({
  space,
  index,
  on,
  dispatch,
  platform,
}: {
  space: Space;
  index: number | null;
  on: boolean;
  dispatch: Dispatch;
  platform: Platform;
}): React.ReactElement {
  const theme = useTheme();
  const pinned = space.tabs.filter((tab) => tab.pinned).length;
  const note = space.agent ? "Where agents work, apart from yours" : `${count(space.tabs.length, "tab")}${pinned > 0 ? ` · ${pinned} pinned` : ""}`;
  const label = `${space.name}, ${note}${on ? ", showing" : ""}`;
  const hands = useMenuRow({ label: space.name, enabled: true, choose: () => dispatch({ type: "switchSpace", space: space.id }) });
  return (
    <View
      accessibilityRole="menuitem"
      accessibilityLabel={label}
      onPress={() => dispatch({ type: "switchSpace", space: space.id })}
      {...CHOOSE_ON_RELEASE}
      onContextMenu={space.agent ? undefined : () => dispatch({ type: "editSpace", space: space.id })}
      onHoverChange={hands.onHoverChange}
      onLayout={hands.onLayout}
      style={{
        flexDirection: "row",
        alignItems: "center",
        height: 48,
        gap: SPACE.md,
        paddingLeft: SPACE.md,
        paddingRight: 10,
        borderRadius: 24,
        backgroundColor: hands.active ? theme.panelHover : undefined,
      }}
    >
      <SpaceMark space={space} size={22} ground={hands.active ? theme.panelHover : theme.panel} />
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
}

/** All Spaces' card over the track, with its header's buttons. */
function SpacesCard({
  state,
  dispatch,
  platform,
  look,
  current,
  children,
}: {
  state: BrowserState;
  dispatch: Dispatch;
  platform: Platform;
  look: GlassLook;
  current: Space | undefined;
  children: React.ReactNode;
}): React.ReactElement {
  const theme = useTheme();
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
      {children}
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
