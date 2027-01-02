/** What a page's menus and lists are drawn with (`PageMenu.tsx`, `SelectList.tsx`): the card, its rows, a submenu beside one. */
// conventions: >300 lines — a popup's card, its rows and its submenu; split when next touched
import { type Bounds, Text, View, type ViewHandle } from "@mirinjs/metal";
import { type RefObject, useEffect, useRef } from "react";
import type { SelectItem } from "../bridge/protocol.ts";
import type { MenuEntry, SubEntry } from "../state/menus.ts";
import type { Box as Anchor, PlaceOptions, Size } from "../state/place.ts";
import { HEIGHT, RADIUS, SHADOW, TYPE, useTheme } from "../theme.ts";
import { Icon, type IconName } from "./icons.tsx";
import { MenuFrame, useFrame, useMenuFrame, useMenuRow } from "./menu-hands.tsx";
import { PlacedContent, usePlaced } from "./placed.tsx";
import { CHOOSE_ON_RELEASE, PASS_RIGHT_PRESS } from "./presses.ts";

export const MENU_WIDTH = 248;
export const ROW = HEIGHT.menu;
/** A menu's inside edge (the Menus board). */
const PAD = 6;
/** What a popup's frame adds round its rows: its inside edge and border, both sides. */
const CHROME = 2 * PAD + 2;
/** A line between groups, with its room above and below. */
const LINE = 11;
/** The zoom row, a little taller than a row for its steps. */
const ZOOM_ROW = ROW + 4;

/**
 * A popup's outside, over the whole window: a press there, with either button, puts it away. A left
 * press reaches nothing under it (the page never hears the click that closed its menu); a right
 * press goes on to what is under it once the popup is gone, so it opens the menu there (`presses.ts`).
 */
export function Outside({ onPress }: { onPress: () => void }): React.ReactElement {
  return <View accessibilityLabel="Close" occlude onPress={onPress} onContextMenu={onPress} {...PASS_RIGHT_PRESS} style={{ position: "absolute", top: 0, left: 0, right: 0, bottom: 0 }} />;
}

/**
 * A popup's card at its anchor (a point for a menu, the field for a list), kept inside the window:
 * it flips, slides and, when it is still too tall, scrolls (`state/place.ts`).
 */
export function Popup({
  anchor,
  width,
  height,
  bounds,
  role = "menu",
  label,
  place,
  onHoverChange,
  onShown,
  children,
}: {
  /** What a screen reader calls it. */
  label?: string;
  /** How it sits by its anchor: under it (a menu, a list), or beside it (a submenu by its row). */
  place?: PlaceOptions;
  onHoverChange?: (hovered: boolean) => void;
  onShown?: () => void;
  anchor: Anchor;
  width: number;
  /** Its height before it is measured, frame included. */
  height: number;
  bounds: Size;
  role?: "menu" | "listbox";
  children: React.ReactNode;
}) {
  const theme = useTheme();
  const { at, onContent, inner } = usePlaced(anchor, { width, height }, bounds, CHROME, place ?? { gap: anchor.height > 0 ? 2 : 0 });
  return (
    <View
      accessibilityRole={role}
      {...(label ? { accessibilityLabel: label } : {})}
      {...(onHoverChange ? { onHoverChange } : {})}
      occlude
      style={{
        position: "absolute",
        left: at.left,
        top: at.top,
        width: at.width,
        padding: PAD,
        backgroundColor: theme.panel,
        borderRadius: RADIUS.menu,
        borderWidth: 1,
        borderColor: theme.popLine,
        shadow: SHADOW.pop,
      }}
    >
      <PlacedContent inner={inner} onContent={onContent} {...(onShown ? { onShown } : {})}>
        {children}
      </PlacedContent>
    </View>
  );
}

/** A menu's height before it is measured: its rows, lines and zoom row, and its frame. */
export function menuHeight(entries: readonly MenuEntry[]): number {
  return CHROME + entries.reduce((sum, entry) => sum + (entry.kind === "line" ? LINE : entry.kind === "zoom" ? ZOOM_ROW : ROW), 0);
}

/** A list's height before it is measured. */
export function listHeight(items: readonly SelectItem[]): number {
  return CHROME + items.reduce((sum, item) => sum + (item.kind === "separator" ? LINE : ROW), 0);
}

/**
 * A row of a menu or a list: highlighted while the pointer is on it or the keys reached it (one
 * highlight, `menu-hands.tsx`), chosen with a press, Enter or Space.
 */
export function Row({
  label,
  icon,
  keys,
  enabled = true,
  checked,
  on,
  muted = false,
  lead,
  onPress,
  open,
  expanded = false,
  chosen = false,
  role = "menuitem",
  onBox,
  rowRef,
}: {
  rowRef?: RefObject<ViewHandle | null>;
  label: string;
  /** A menu's item has its icon, or the room for one. */
  icon?: IconName | null;
  /** Drawn in the icon's place (a Space's mark). */
  lead?: React.ReactNode;
  keys?: string | null;
  enabled?: boolean;
  /** A `<select>`'s chosen option shows a check; undefined leaves no room for one. */
  checked?: boolean;
  /** A menu's check box or radio row: its check, when on, stands in the icon's place. */
  on?: boolean;
  muted?: boolean;
  onPress?: () => void;
  /** It opens a submenu beside it (a chevron at the end): `keys`, the keys opened it. */
  open?: (keys: boolean) => void;
  /** Its submenu is open. */
  expanded?: boolean;
  /** Highlighted as the list opens (its chosen option). */
  chosen?: boolean;
  role?: "menuitem" | "option";
  /** Where it was drawn, in window pixels (a submenu opens beside it). */
  onBox?: (bounds: Bounds) => void;
}): React.ReactElement {
  const theme = useTheme();
  const live = enabled && !muted && (onPress !== undefined || open !== undefined);
  const hands = useMenuRow({
    label,
    enabled: live,
    ...(onPress ? { choose: onPress } : {}),
    ...(open ? { open } : {}),
    expanded,
    chosen,
  });
  // A row the keys reach in a long list is scrolled into view (one the pointer is on already shows).
  const own = useRef<ViewHandle>(null);
  const handle = rowRef ?? own;
  useEffect(() => {
    if (hands.active) handle.current?.scrollIntoView();
  }, [hands.active]);
  return (
    <View
      ref={handle}
      accessibilityRole={muted ? "text" : role}
      accessibilityLabel={label}
      accessibilityState={{
        disabled: !enabled,
        ...(role === "option" ? { selected: checked === true } : {}),
        ...(on !== undefined ? { checked: on } : {}),
        ...(open ? { expanded } : {}),
      }}
      onPress={live ? (onPress ?? (open ? () => open(false) : undefined)) : undefined}
      {...(live ? CHOOSE_ON_RELEASE : {})}
      onHoverChange={hands.onHoverChange}
      onLayout={(bounds) => {
        hands.onLayout(bounds);
        onBox?.(bounds);
      }}
      style={{
        height: ROW,
        flexDirection: "row",
        alignItems: "center",
        gap: 10,
        paddingHorizontal: 10,
        borderRadius: RADIUS.item,
        backgroundColor: live && (hands.active || expanded) ? theme.panelHover : undefined,
      }}
    >
      {checked === undefined ? null : (
        <View style={{ width: 14 }}>{checked ? <Icon name="check" size={14} color={theme.accentInk} weight="bold" /> : null}</View>
      )}
      {lead ? <View style={{ width: 16, alignItems: "center" }}>{lead}</View> : null}
      {on === undefined || lead ? null : (
        <View style={{ width: 16, alignItems: "center" }}>{on ? <Icon name="check" size={14} color={enabled ? theme.accentInk : theme.off} weight="bold" /> : null}</View>
      )}
      {icon === undefined || lead || on !== undefined ? null : (
        <View style={{ width: 16 }}>{icon ? <Icon name={icon} size={16} color={enabled ? theme.mute : theme.off} /> : null}</View>
      )}
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text
          numberOfLines={1}
          style={{
            fontSize: TYPE.row,
            color: !enabled ? theme.off : muted ? theme.mute : theme.ink,
            fontWeight: muted ? "semibold" : "normal",
          }}
        >
          {label}
        </Text>
      </View>
      {keys ? <Text style={{ fontSize: TYPE.caption, color: theme.mute }}>{keys}</Text> : null}
      {open ? <Icon name="chevronRight" size={14} color={theme.mute} /> : null}
    </View>
  );
}

export function Line(): React.ReactElement {
  const theme = useTheme();
  return <View accessibilityRole="separator" style={{ height: 1, marginTop: 5, marginBottom: 5, marginLeft: 8, marginRight: 8, backgroundColor: theme.line }} />;
}

/**
 * A submenu beside its row: its first row in line with it, on the side with room. The pointer in it
 * keeps it open (`menu-hands.tsx`); ← or Escape goes back to the menu it came from.
 */
export function Beside({
  row,
  label,
  rows,
  first,
  bounds,
  back,
  close,
  closeSub,
  after,
  children,
}: {
  row: Bounds;
  label: string;
  /** Its rows (or how many), for its height before it is measured. */
  rows: number | readonly SubEntry[];
  first: boolean;
  bounds: Size;
  back: () => void;
  close: () => void;
  /** Close a submenu of its own. */
  closeSub?: () => void;
  /** Its own submenu, beside it (in its frame, outside its card). */
  after?: React.ReactNode;
  children: React.ReactNode;
}): React.ReactElement {
  const parent = useFrame();
  const frame = useMenuFrame({ close, back, first, ...(closeSub ? { closeSub } : {}) });
  // The parent's frame round the row: the submenu opens past its edge, its first row by the row.
  const edge = PAD + 1;
  const anchor = { x: row.x - edge, y: row.y - edge, width: row.width + 2 * edge, height: row.height };
  const height = typeof rows === "number" ? CHROME + rows * ROW : CHROME + rows.reduce((sum, item) => sum + (item.kind === "line" ? LINE : ROW), 0);
  return (
    <MenuFrame value={frame}>
      <Popup
        anchor={anchor}
        width={MENU_WIDTH}
        height={height}
        bounds={bounds}
        label={label}
        place={{ side: "beside", gap: 2 }}
        onHoverChange={(hovered) => {
          if (hovered) parent?.stay();
        }}
      >
        {children}
      </Popup>
      {after}
    </MenuFrame>
  );
}

