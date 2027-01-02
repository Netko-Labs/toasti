/**
 * What the shell's own menus are made of: a menu, its rows and the lines between groups, and where
 * it opens. On macOS a menu of rows alone is the system's (`native-menu.tsx`); one with a field or
 * a list in it, and every menu elsewhere, is drawn here.
 */
// conventions: >300 lines — a menu's frame and its rows; split when next touched
import { type Bounds, Text, View } from "@mirinjs/metal";
import { Children, createContext, Fragment, isValidElement, useContext, useState } from "react";
import type { GlassLook } from "../glass.ts";
import type { NativeRow } from "../state/native-menu.ts";
import { type Box, type PlaceOptions, point, type Size } from "../state/place.ts";
import type { BrowserState } from "../state/types.ts";
import { HEIGHT, RADIUS, SHADOW, TYPE, useTheme } from "../theme.ts";
import { Icon, type IconName } from "./icons.tsx";
import { MenuFrame, useFrame, useMenuFrame, useMenuRow } from "./menu-hands.tsx";
import { NativeMenu, useNativeMenus } from "./native-menu.tsx";
import { GlassTint } from "./parts.tsx";
import { PlacedContent, usePlaced } from "./placed.tsx";
import { CHOOSE_ON_RELEASE } from "./presses.ts";

export const MENU_WIDTH = 240;
/** A menu's inside edge (the Menus board). */
const MENU_PAD = 6;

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

/** Puts away the menu that shows, for one macOS draws: nothing of the shell's hears the press or Escape that closes it. */
export const CloseMenuContext = createContext<(() => void) | null>(null);

interface MenuProps {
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
}

/** A menu of `Item`s and `Divider`s: the system's on macOS, drawn elsewhere or with anything else in it. */
export function Menu(props: MenuProps): React.ReactElement {
  const open = useNativeMenus();
  const close = useContext(CloseMenuContext);
  const [isDrawn, setDrawn] = useState(false);
  const { at, label } = props;
  const rows = open && close && !isDrawn && "anchor" in at ? nativeRows(props.children) : null;
  if (!open || !close || !rows || !("anchor" in at)) return <DrawnMenu {...props} />;
  const { x, y } = at.anchor;
  // A step of the same menu is another one, opened anew.
  return <NativeMenu key={`${label} ${x} ${y}`} open={open} rows={rows} x={x} y={y} onDismiss={close} onChosen={close} onUnsupported={() => setDrawn(true)} />;
}

/** What `Item`s and `Divider`s say, or null with anything else among them. */
export function nativeRows(children: React.ReactNode): NativeRow[] | null {
  const rows: NativeRow[] = [];
  const nodes: React.ReactNode[] = [];
  // Unlike `Children.toArray`, it leaves the keys as written.
  Children.forEach(children, (node) => { nodes.push(node); });
  for (const node of nodes) {
    if (node === null || node === undefined) continue;
    if (!isValidElement<{ children?: React.ReactNode }>(node)) return null;
    if (node.type === Fragment) {
      const inner = nativeRows(node.props.children);
      if (!inner) return null;
      rows.push(...inner);
    } else if (node.type === Divider) rows.push({ kind: "line" });
    else if (node.type === Item) rows.push(nativeRow(node.key, node.props as ItemProps));
    else return null;
  }
  return rows;
}

function nativeRow(key: string | null, { label: name, detail, checked, onPress, sub, depth = 0 }: ItemProps): NativeRow {
  const label = "\u2003".repeat(depth) + name;
  const items = sub === undefined ? null : nativeRows(sub);
  return {
    kind: "item",
    key: key ?? label,
    label,
    ...(items?.length ? { items } : { keys: detail, run: onPress, ...(checked === undefined ? {} : { checked }) }),
  };
}

/**
 * A menu's card with its rows (`Item`), which the keys and the pointer share (`menu-hands.tsx`):
 * Escape is the window's (it closes the overlay), unless it is a submenu (`back`).
 */
function DrawnMenu({
  look,
  at,
  label,
  width = MENU_WIDTH,
  back,
  first = false,
  closeSub,
  after,
  children,
}: MenuProps): React.ReactElement {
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

interface ItemProps {
  /** It opens a submenu beside it instead (`keys`: the keys opened it); a chevron shows. */
  open?: (keys: boolean) => void;
  /** That submenu's `Item`s, for macOS, which opens it itself (or asks `open` or `onPress` when they aren't rows alone). */
  sub?: React.ReactNode;
  /** How deep it is in a tree of folders, for macOS (`lead` draws it elsewhere). */
  depth?: number;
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
}: ItemProps): React.ReactElement {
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

