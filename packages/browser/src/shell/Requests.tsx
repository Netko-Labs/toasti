/**
 * What Chrome asks the shell to show over a page, drawn in Metal
 * (docs/bridge.md, "Popups and dialogs"): a context menu at the pointer, a
 * `<select>`'s options under it, JavaScript dialogs, logins and permission
 * prompts and an extension's install (what it may do) as sheets over the page, and a
 * notification request held quietly
 * as a chip, and the pickers of date, time and colour fields
 * (`Pickers.tsx`). Each is answered by its id (`answer`); a press outside a
 * menu or Escape dismisses it.
 *
 * Laid over the whole window: a popup is placed from the painted box of the embed it came from
 * (Chrome's places are that page's coordinates, `state/popups.ts`), and its outside covers the
 * window, the sidebar included; the sheets are laid over the page area.
 */
import { type Bounds, Text, TextInput, View, type ViewHandle } from "@mirinjs/metal";
import { type RefObject, useEffect, useRef, useState } from "react";
import type { Answer, FileRequest, PermissionKind, SelectItem, ShellRequest } from "../bridge/protocol.ts";
import { chooserStart } from "../state/folders.ts";
import { FolderPicker } from "./FolderPicker.tsx";
import type { Platform } from "../platform.ts";
import { cleanLink } from "../state/clean-link.ts";
import { type ExtensionInstallRequest, installWords } from "../state/extensions.ts";
import { type ChromeEntry, type MenuEntry, menuEntries, type SubEntry } from "../state/menus.ts";
import { point, type Box as Anchor, type PlaceOptions, type Size } from "../state/place.ts";
import { MenuFrame, useFrame, useMenuFrame, useMenuRow } from "./menu-hands.tsx";
import { PlacedContent, usePlaced } from "./placed.tsx";
import { type Box, inWindow, type Owners } from "../state/popups.ts";
import type { ReadingEntry } from "../state/reading-list.ts";
import type { Action, Space, Tab } from "../state/types.ts";
import { HEIGHT, RADIUS, SHADOW, SPACE, TYPE, useTheme } from "../theme.ts";
import { useCopy } from "./clipboard.ts";
import { Icon, type IconName } from "./icons.tsx";
import { useFieldKeys } from "./field-keys.ts";
import { SpaceMark } from "./parts.tsx";
import { Picker } from "./Pickers.tsx";
import { CHOOSE_ON_RELEASE, PASS_RIGHT_PRESS } from "./presses.ts";

const MENU_WIDTH = 248;
const ROW = HEIGHT.menu;
/** A menu's inside edge (the Menus board). */
const PAD = 6;
/** What a popup's frame adds round its rows: its inside edge and border, both sides. */
const CHROME = 2 * PAD + 2;
/** A line between groups, with its room above and below. */
const LINE = 11;
/** The zoom row, a little taller than a row for its steps. */
const ZOOM_ROW = ROW + 4;

const fill = { position: "absolute", top: 0, left: 0, right: 0, bottom: 0 } as const;

/** The request shown: a menu or popup first, then the oldest sheet; quiet ones are chips. */
export function frontRequest(requests: readonly ShellRequest[]): ShellRequest | null {
  const popup = requests.find((r) => r.type === "menu" || r.type === "select" || r.type === "picker");
  return popup ?? requests.find((r) => !(r.type === "permission" && r.quiet)) ?? null;
}

/** What a context menu adds of the shell's own: the page's tab (its clean link, its zoom), a link's Spaces and split. */
export interface MenuContext {
  platform: Platform;
  /** The tab a request came from, by Chrome's id. */
  tabOf: (engineTab: number) => Tab | undefined;
  canZoom: boolean;
  /** The Spaces a link may open in: the person's others. */
  spaces: readonly Space[];
  /** Whether a pane can still be added beside the page. */
  canSplit: boolean;
  /** Chrome's reading list, for a link's Read later. */
  readingList?: readonly ReadingEntry[];
  /** The search engine the person picked, by name (none yet: the first search asks). */
  engine?: string | null;
  /** The chords the shell takes from a page (`passKeys`): Chrome's keys among them aren't shown. */
  taken?: readonly string[];
  dispatch: (action: Action) => void;
}

export function Requests({
  requests,
  answer,
  menu,
  home = "/",
  owners,
  area = null,
  idOf,
  window,
}: {
  /** The window's size: a popup is kept inside it (`state/place.ts`); measured here until the shell knows it. */
  window?: Size;
  /** The requests of the pages that show, oldest first (`shownRequests`). */
  requests: readonly ShellRequest[];
  answer: (answer: Answer) => void;
  menu?: MenuContext;
  /** The person's home folder, where a file dialog with no place opens. */
  home?: string;
  /** Where each showing page's embed is painted, by tab (`Page`'s `onOwners`): a popup goes there. */
  owners: Owners;
  /** The page area, in window pixels: the sheets go over it (the whole window until it is known). */
  area?: Box | null;
  /** The shell's tab for Chrome's. */
  idOf: (engineTab: number) => string;
}): React.ReactElement | null {
  const front = frontRequest(requests);
  const quiet = requests.filter((r) => r.type === "permission" && r.quiet);
  // The layer covers the window: until the shell says its size, the layer's own is it. A popup waits for one.
  const [measured, setMeasured] = useState<Size | null>(null);
  const bounds = window ?? measured;
  if (!front && quiet.length === 0) return null;
  const owner =
    bounds && front && (front.type === "menu" || front.type === "select" || front.type === "picker") ? owners.get(idOf(front.tab)) : undefined;
  const sheets = area ? { position: "absolute", left: area.x, top: area.y, width: area.width, height: area.height } as const : fill;
  return (
    <View
      style={fill}
      onLayout={(box) => setMeasured((was) => (was && was.width === box.width && was.height === box.height ? was : { width: box.width, height: box.height }))}
    >
      <View style={sheets}>
        {quiet.map((r) => (r.type === "permission" ? <QuietChip key={r.id} request={r} answer={answer} /> : null))}
      </View>
      {front ? (
        // A trap, new for each request: as it appears it takes the keyboard from the page, so
        // Escape reaches the shell and not the page behind it (mirin's `focusTrap`).
        <View key={`${front.type}:${front.id}`} focusTrap style={owner ? fill : sheets}>
          {front.type === "menu" && owner && bounds ? <Menu request={inWindow(front, owner)} answer={answer} context={menu} bounds={bounds} /> : null}
          {front.type === "select" && owner && bounds ? <Select request={inWindow(front, owner)} answer={answer} bounds={bounds} /> : null}
          {front.type === "picker" && owner ? <Picker request={inWindow(front, owner)} answer={answer} /> : null}
          {front.type === "dialog" ? <DialogSheet request={front} answer={answer} /> : null}
          {front.type === "auth" ? <AuthSheet request={front} answer={answer} /> : null}
          {front.type === "permission" ? <PermissionSheet request={front} answer={answer} /> : null}
          {front.type === "extensionInstall" ? <ExtensionInstallSheet request={front} answer={answer} /> : null}
          {front.type === "file" ? <FileSheet request={front} answer={answer} home={home} /> : null}
        </View>
      ) : null}
    </View>
  );
}

/**
 * A popup's outside, over the whole window: a press there, with either button, puts it away. A left
 * press reaches nothing under it (the page never hears the click that closed its menu); a right
 * press goes on to what is under it once the popup is gone, so it opens the menu there (`presses.ts`).
 */
export function Outside({ onPress }: { onPress: () => void }): React.ReactElement {
  return <View accessibilityLabel="Close" occlude onPress={onPress} onContextMenu={onPress} {...PASS_RIGHT_PRESS} style={fill} />;
}

/**
 * A popup's card at its anchor (a point for a menu, the field for a list), kept inside the window:
 * it flips, slides and, when it is still too tall, scrolls (`state/place.ts`).
 */
function Popup({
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
function Row({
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

function Line(): React.ReactElement {
  const theme = useTheme();
  return <View accessibilityRole="separator" style={{ height: 1, marginTop: 5, marginBottom: 5, marginLeft: 8, marginRight: 8, backgroundColor: theme.line }} />;
}

function Menu({
  request,
  answer,
  context,
  bounds,
}: {
  request: Extract<ShellRequest, { type: "menu" }>;
  answer: (a: Answer) => void;
  context: MenuContext | undefined;
  bounds: Size;
}) {
  const copy = useCopy();
  // The submenu open beside its row ("Open in Space ›", or one of Chrome's); `first`: the keys opened it.
  const [sub, setSub] = useState<{ row: string; first: boolean } | null>(null);
  const openers = useRef(new Map<string, Bounds>());
  const tab = context?.tabOf(request.tab);
  const web = tab !== undefined && /^https?:/.test(tab.url);
  const spaces = context?.spaces ?? [];
  const entries = menuEntries(request.items, context?.platform ?? "linux", {
    page: web ? tab.url : null,
    zoom: web && context?.canZoom === true,
    link: request.link,
    spaces: spaces.length > 0,
    split: context?.canSplit === true,
    ...(context?.readingList ? { readingList: context.readingList } : {}),
    ...(context?.engine !== undefined ? { engine: context.engine } : {}),
    ...(context?.taken ? { taken: context.taken } : {}),
  });
  const dismiss = (): void => answer({ id: request.id });
  const choose = (id: string): void => {
    // Chrome's language settings are a WebUI page: Toasti's own Settings › Languages instead, Chrome told nothing.
    if (id === "languageSettings") {
      context?.dispatch({ type: "openPage", page: "settings", section: "languages" });
      dismiss();
      return;
    }
    // Searching the selection is the shell's, with the engine the person picked (Chrome does nothing with it).
    if (id === "searchSelection" && request.selection.trim()) {
      context?.dispatch({ type: "go", text: request.selection, newTab: true, search: true });
    }
    answer({ id: request.id, choice: id });
  };
  const frame = useMenuFrame({ close: dismiss, closeSub: () => setSub(null) });
  const opened = sub ? entries.find((entry): entry is ChromeEntry => entry.kind === "chrome" && entry.id === sub.row && entry.items !== undefined) : undefined;
  const opener = sub ? openers.current.get(sub.row) : undefined;
  return (
    <>
      <Outside onPress={dismiss} />
      <MenuFrame value={frame}>
        <Popup anchor={point(request.x, request.y)} width={MENU_WIDTH} height={menuHeight(entries)} bounds={bounds}>
          {entries.map((entry, i) => {
            switch (entry.kind) {
              case "line":
                // biome-ignore lint/suspicious/noArrayIndexKey: a line has no id
                return <Line key={`line-${i}`} />;
              case "cleanLink":
                return (
                  <Row
                    key="cleanLink"
                    label="Copy clean link"
                    icon="link"
                    onPress={() => {
                      copy(cleanLink(entry.url));
                      dismiss();
                    }}
                  />
                );
              case "readLater":
                return (
                  <Row
                    key="readLater"
                    label={entry.kept ? "Remove from Read later" : "Read later"}
                    icon="clock"
                    onPress={() => {
                      context?.dispatch(entry.kept ? { type: "removeReadLater", url: entry.url } : { type: "readLater", url: entry.url, title: entry.url });
                      dismiss();
                    }}
                  />
                );
              case "openInSpace":
                return (
                  <Row
                    key="openInSpace"
                    label="Open in Space"
                    icon="stack"
                    open={(keys) => setSub({ row: "openInSpace", first: keys })}
                    expanded={sub?.row === "openInSpace"}
                    onBox={(box) => {
                      openers.current.set("openInSpace", box);
                    }}
                  />
                );
              case "zoom":
                return tab && context ? <ZoomRow key="zoom" tab={tab} dispatch={context.dispatch} /> : null;
              default:
                return <ChromeRow key={entry.id} entry={entry} choose={choose} sub={sub} setSub={setSub} openers={openers.current} />;
            }
          })}
        </Popup>
        {sub?.row === "openInSpace" && context && opener ? (
          <Beside row={opener} label="Open in Space" rows={spaces.length} first={sub.first} bounds={bounds} back={() => setSub(null)} close={dismiss}>
            {spaces.map((space) => (
              <Row
                key={space.id}
                label={space.name}
                lead={<SpaceMark space={space} size={16} />}
                onPress={() => {
                  context.dispatch({ type: "openInSpace", url: request.link, space: space.id });
                  dismiss();
                }}
              />
            ))}
          </Beside>
        ) : null}
        {opened?.items && opener ? (
          <ChromeSubmenu entry={opened} row={opener} first={sub?.first === true} bounds={bounds} back={() => setSub(null)} close={dismiss} choose={choose} />
        ) : null}
      </MenuFrame>
    </>
  );
}

/**
 * One of Chrome's rows: its words, icon (or its check, for a check box or radio row) and keys; a
 * submenu's row opens its rows beside it (`ChromeSubmenu`).
 */
function ChromeRow({
  entry,
  choose,
  sub,
  setSub,
  openers,
}: {
  entry: ChromeEntry;
  choose: (id: string) => void;
  sub: { row: string; first: boolean } | null;
  setSub: (sub: { row: string; first: boolean } | null) => void;
  /** Where each opener was drawn, for its submenu. */
  openers: Map<string, Bounds>;
}): React.ReactElement {
  if (entry.items) {
    return (
      <Row
        label={entry.label}
        icon={entry.icon}
        enabled={entry.enabled}
        open={(keys) => setSub({ row: entry.id, first: keys })}
        expanded={sub?.row === entry.id}
        onBox={(box) => {
          openers.set(entry.id, box);
        }}
      />
    );
  }
  return (
    <Row
      label={entry.label}
      icon={entry.icon}
      keys={entry.keys}
      enabled={entry.enabled}
      {...(entry.check ? { on: entry.checked === true } : {})}
      onPress={() => choose(entry.id)}
    />
  );
}

/** A submenu of Chrome's beside its row: its rows, and their own submenus beside them (four levels at most, as Chrome sends). */
function ChromeSubmenu({
  entry,
  row,
  first,
  bounds,
  back,
  close,
  choose,
}: {
  entry: ChromeEntry;
  row: Bounds;
  first: boolean;
  bounds: Size;
  back: () => void;
  close: () => void;
  choose: (id: string) => void;
}): React.ReactElement {
  const [sub, setSub] = useState<{ row: string; first: boolean } | null>(null);
  const openers = useRef(new Map<string, Bounds>());
  const items = entry.items ?? [];
  const opened = sub ? items.find((item): item is ChromeEntry => item.kind === "chrome" && item.id === sub.row && item.items !== undefined) : undefined;
  const opener = sub ? openers.current.get(sub.row) : undefined;
  return (
    <Beside
      row={row}
      label={entry.label}
      rows={items}
      first={first}
      bounds={bounds}
      back={back}
      close={close}
      closeSub={() => setSub(null)}
      after={opened && opener ? <ChromeSubmenu entry={opened} row={opener} first={sub?.first === true} bounds={bounds} back={() => setSub(null)} close={close} choose={choose} /> : null}
    >
      {items.map((item: SubEntry, i) =>
        item.kind === "line" ? (
          // biome-ignore lint/suspicious/noArrayIndexKey: a line has no id
          <Line key={`line-${i}`} />
        ) : (
          <ChromeRow key={item.id} entry={item} choose={choose} sub={sub} setSub={setSub} openers={openers.current} />
        ),
      )}
    </Beside>
  );
}

/**
 * A submenu beside its row: its first row in line with it, on the side with room. The pointer in it
 * keeps it open (`menu-hands.tsx`); ← or Escape goes back to the menu it came from.
 */
function Beside({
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

/** The page's zoom, in steps, with the menu kept open: Chrome answers the new zoom (`Tab.zoom`). */
function ZoomRow({ tab, dispatch }: { tab: Tab; dispatch: (action: Action) => void }): React.ReactElement {
  const theme = useTheme();
  const percent = tab.zoom ?? 100;
  const step = (how: "in" | "out", label: string, icon: IconName): React.ReactElement => (
    <View
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={() => dispatch({ type: "zoom", tab: tab.id, how })}
      style={{ width: 26, height: 26, flexShrink: 0, borderRadius: RADIUS.pill, alignItems: "center", justifyContent: "center", hoverBackgroundColor: theme.fieldHover }}
    >
      <Icon name={icon} size={13} color={theme.ink} />
    </View>
  );
  return (
    <View style={{ height: ROW + 4, flexDirection: "row", alignItems: "center", gap: 10, paddingLeft: 10, paddingRight: 4 }}>
      <Icon name="search" size={16} color={theme.mute} />
      <View style={{ flex: 1 }}>
        <Text style={{ fontSize: TYPE.row, color: theme.ink }}>Zoom</Text>
      </View>
      <View style={{ flexDirection: "row", alignItems: "center", height: 26, borderRadius: RADIUS.pill, backgroundColor: theme.panelHover }}>
        {step("out", "Zoom out", "minus")}
        <View accessibilityLabel={`Zoom ${percent}%`} style={{ width: 44, alignItems: "center" }}>
          <Text style={{ fontSize: TYPE.caption, fontWeight: "semibold", color: percent === 100 ? theme.ink : theme.accentInk }}>{`${percent}%`}</Text>
        </View>
        {step("in", "Zoom in", "plus")}
      </View>
    </View>
  );
}

/**
 * A `<select>`'s options under the field (above it when only that fits), opened at the chosen one,
 * which is highlighted: the arrows, Home and End, typing an option's first letters, Enter and Space
 * work as in a page's own list (`menu-hands.tsx`).
 */
function Select({ request, answer, bounds }: { request: Extract<ShellRequest, { type: "select" }>; answer: (a: Answer) => void; bounds: Size }) {
  const chosen = useRef<ViewHandle>(null);
  const dismiss = (): void => answer({ id: request.id });
  const frame = useMenuFrame({ close: dismiss });
  // A long list opens scrolled to its chosen option, once the host has laid it out.
  const shown = (): void => chosen.current?.scrollIntoView();
  const field = { x: request.x, y: request.y, width: request.width, height: request.height };
  return (
    <>
      <Outside onPress={dismiss} />
      <MenuFrame value={frame}>
        <Popup anchor={field} width={Math.max(request.width, 160)} height={listHeight(request.items)} bounds={bounds} role="listbox" onShown={shown}>
          {request.items.map((item: SelectItem, index) => {
            // biome-ignore lint/suspicious/noArrayIndexKey: options are by index
            if (item.kind === "separator") return <Line key={index} />;
            // biome-ignore lint/suspicious/noArrayIndexKey: options are by index
            if (item.kind === "group") return <Row key={index} label={item.label} muted />;
            return (
              <Row
                // biome-ignore lint/suspicious/noArrayIndexKey: options are by index
                key={index}
                label={item.label}
                role="option"
                enabled={item.enabled}
                checked={index === request.selected || item.checked}
                chosen={index === request.selected}
                {...(index === request.selected ? { rowRef: chosen } : {})}
                onPress={() => answer({ id: request.id, indices: [index] })}
              />
            );
          })}
        </Popup>
      </MenuFrame>
    </>
  );
}

function Button({
  label,
  primary = false,
  onPress,
}: {
  label: string;
  primary?: boolean;
  onPress: () => void;
}): React.ReactElement {
  const theme = useTheme();
  return (
    <View
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      style={{
        height: HEIGHT.small,
        paddingHorizontal: SPACE.md,
        borderRadius: RADIUS.control,
        alignItems: "center",
        justifyContent: "center",
        backgroundColor: primary ? theme.accent : theme.field,
        hoverBackgroundColor: primary ? undefined : theme.fieldHover,
      }}
    >
      <Text style={{ fontSize: TYPE.row, fontWeight: "semibold", color: primary ? "#FFFFFF" : theme.ink }}>{label}</Text>
    </View>
  );
}

/** A sheet over the page: the page dims behind it, and it waits for an answer. */
function Sheet({ title, children }: { title: string; children: React.ReactNode }): React.ReactElement {
  const theme = useTheme();
  return (
    <View occlude style={{ ...fill, alignItems: "center", paddingTop: 72, backgroundColor: theme.scrim, borderRadius: RADIUS.card }}>
      <View
        accessibilityRole="dialog"
        accessibilityLabel={title}
        style={{
          width: 420,
          padding: SPACE.xl,
          gap: SPACE.md,
          backgroundColor: theme.panel,
          borderRadius: RADIUS.sheet,
          borderWidth: 1,
          borderColor: theme.popLine,
          shadow: SHADOW.sheet,
        }}
      >
        <Text style={{ fontSize: TYPE.body + 2, fontWeight: "semibold", color: theme.ink }}>{title}</Text>
        {children}
      </View>
    </View>
  );
}

function Buttons({ children }: { children: React.ReactNode }): React.ReactElement {
  return (
    <View style={{ flexDirection: "row", justifyContent: "flex-end", gap: SPACE.sm, marginTop: SPACE.sm }}>
      {children}
    </View>
  );
}

function Body({ children }: { children: string }): React.ReactElement | null {
  const theme = useTheme();
  if (!children) return null;
  return <Text style={{ fontSize: TYPE.body, color: theme.ink2 }}>{children}</Text>;
}

function Field({
  value,
  onChange,
  onSubmit,
  placeholder,
  secure = false,
  autoFocus = false,
}: {
  value: string;
  onChange: (text: string) => void;
  onSubmit: () => void;
  placeholder?: string;
  secure?: boolean;
  autoFocus?: boolean;
}): React.ReactElement {
  const theme = useTheme();
  const fieldKeys = useFieldKeys();
  return (
    <TextInput
      value={value}
      autoFocus={autoFocus}
      secureTextEntry={secure}
      placeholder={placeholder}
      onChangeText={onChange}
      onSubmitEditing={onSubmit}
      onKeyPress={fieldKeys}
      style={{
        height: HEIGHT.row,
        fontSize: TYPE.body,
        color: theme.ink,
        placeholderColor: theme.mute,
        backgroundColor: theme.field,
        paddingLeft: SPACE.md,
        paddingRight: SPACE.md,
        borderRadius: RADIUS.control,
        borderColor: theme.line,
        focusBorderColor: theme.focus,
      }}
    />
  );
}

/** Where the page that asks is, for a sheet's words: its host, or the address. */
export function siteOf(url: string): string {
  try {
    return new URL(url).host || url;
  } catch {
    return url;
  }
}

function DialogSheet({
  request,
  answer,
}: {
  request: Extract<ShellRequest, { type: "dialog" }>;
  answer: (a: Answer) => void;
}): React.ReactElement {
  const [text, setText] = useState(request.default);
  const ok = () => answer({ id: request.id, accept: true, text });
  const cancel = () => answer({ id: request.id, accept: false });
  if (request.kind === "beforeunload") {
    return (
      <Sheet title={request.reload ? "Reload this site?" : "Leave this site?"}>
        <Body>Changes you made may not be saved.</Body>
        <Buttons>
          <Button label="Stay" onPress={cancel} />
          <Button label={request.reload ? "Reload" : "Leave"} primary onPress={ok} />
        </Buttons>
      </Sheet>
    );
  }
  return (
    <Sheet title={request.title || "This page says"}>
      <Body>{request.message}</Body>
      {request.kind === "prompt" ? <Field value={text} onChange={setText} onSubmit={ok} autoFocus /> : null}
      <Buttons>
        {request.kind === "alert" ? null : <Button label="Cancel" onPress={cancel} />}
        <Button label="OK" primary onPress={ok} />
      </Buttons>
    </Sheet>
  );
}

function AuthSheet({
  request,
  answer,
}: {
  request: Extract<ShellRequest, { type: "auth" }>;
  answer: (a: Answer) => void;
}): React.ReactElement {
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const signIn = () => answer({ id: request.id, username, password });
  return (
    <Sheet title={request.proxy ? "The proxy asks you to sign in" : `Sign in to ${request.authority}`}>
      <Body>{request.explanation}</Body>
      <Field value={username} onChange={setUsername} onSubmit={signIn} placeholder="Username" autoFocus />
      <Field value={password} onChange={setPassword} onSubmit={signIn} placeholder="Password" secure />
      <Buttons>
        <Button label="Cancel" onPress={() => answer({ id: request.id })} />
        <Button label="Sign in" primary onPress={signIn} />
      </Buttons>
    </Sheet>
  );
}

const WANTS: Record<PermissionKind, string> = {
  camera: "use your camera",
  microphone: "use your microphone",
  location: "know your location",
  notifications: "send you notifications",
  clipboard: "see what you copy",
};

/** "use your camera and microphone", in the order Chrome asked. */
export function wants(kinds: readonly PermissionKind[]): string {
  const parts = kinds.map((kind) => WANTS[kind]);
  if (parts.length <= 1) return parts[0] ?? "";
  // "use your camera and use your microphone" reads better as one verb.
  if (kinds.every((k) => k === "camera" || k === "microphone")) return "use your camera and microphone";
  return `${parts.slice(0, -1).join(", ")} and ${parts.at(-1)}`;
}

function PermissionSheet({
  request,
  answer,
}: {
  request: Extract<ShellRequest, { type: "permission" }>;
  answer: (a: Answer) => void;
}): React.ReactElement {
  return (
    <Sheet title={`${siteOf(request.origin)} wants to ${wants(request.kinds)}`}>
      <Buttons>
        <Button label="Block" onPress={() => answer({ id: request.id, decision: "block" })} />
        <Button label="Allow this time" onPress={() => answer({ id: request.id, decision: "allowOnce" })} />
        <Button label="Allow" primary onPress={() => answer({ id: request.id, decision: "allow" })} />
      </Buttons>
    </Sheet>
  );
}

/** A notification request held quietly: it tells the site nothing until the person answers. */
function QuietChip({
  request,
  answer,
}: {
  request: Extract<ShellRequest, { type: "permission" }>;
  answer: (a: Answer) => void;
}): React.ReactElement {
  const theme = useTheme();
  return (
    <View
      occlude
      style={{
        position: "absolute",
        right: SPACE.md,
        bottom: SPACE.md,
        flexDirection: "row",
        alignItems: "center",
        gap: SPACE.sm,
        paddingLeft: SPACE.md,
        paddingRight: SPACE.xs,
        height: HEIGHT.large,
        backgroundColor: theme.panel,
        borderRadius: RADIUS.card,
        borderWidth: 1,
        borderColor: theme.popLine,
        shadow: SHADOW.pop,
      }}
    >
      <Text style={{ fontSize: TYPE.row, color: theme.ink }}>
        {`${siteOf(request.origin)} wants to ${wants(request.kinds)}`}
      </Text>
      <Button label="Block" onPress={() => answer({ id: request.id, decision: "block" })} />
      <Button label="Allow" primary onPress={() => answer({ id: request.id, decision: "allow" })} />
    </View>
  );
}

/**
 * Adding an extension (or turning one back on, or giving it more): a consent moment, so it says
 * what the extension may do and leaves the choice to the person; Escape or Cancel says no.
 */
function ExtensionInstallSheet({
  request,
  answer,
}: {
  request: ExtensionInstallRequest;
  answer: (a: Answer) => void;
}): React.ReactElement {
  const words = installWords(request);
  return (
    <Sheet title={words.title}>
      {request.kind === "install" && !request.webStore ? <Body>It doesn’t come from the Chrome Web Store.</Body> : null}
      <Body>{request.permissions.length === 0 ? "It asks for no special access." : "It will be able to:"}</Body>
      {request.permissions.map((permission, index) => (
        <View key={index} style={{ gap: SPACE.xs }}>
          <Body>{permission.text}</Body>
          {permission.details.map((line, at) => (
            <Body key={at}>{`   ${line}`}</Body>
          ))}
        </View>
      ))}
      <Buttons>
        <Button label="Cancel" onPress={() => answer({ id: request.id, accept: false })} />
        <Button label={words.accept} primary onPress={() => answer({ id: request.id, accept: true })} />
      </Buttons>
    </Sheet>
  );
}

const FILE_TITLES: Record<FileRequest["kind"], string> = {
  open: "Open a file",
  openMulti: "Open files",
  folder: "Choose a folder",
  save: "Save as",
};

/** Chrome's file dialog, in the shell's chooser (`FolderPicker`); Cancel answers with no paths. */
function FileSheet({ request, answer, home }: { request: FileRequest; answer: (a: Answer) => void; home: string }) {
  const start = chooserStart(request.path, home);
  const extensions = request.accept.flatMap((type) => type.extensions);
  const cancel = () => answer({ id: request.id });
  const title = request.title || FILE_TITLES[request.kind];
  if (request.kind === "folder") {
    return <FolderPicker title={title} start={start.folder} home={home} onPick={(folder) => answer({ id: request.id, paths: [folder] })} onCancel={cancel} />;
  }
  return (
    <FolderPicker
      title={title}
      start={start.folder}
      home={home}
      onCancel={cancel}
      files={{
        mode: request.kind,
        extensions: extensions.length > 0 ? extensions : null,
        allFiles: request.allFiles,
        name: start.name,
        onPick: (paths) => answer({ id: request.id, paths }),
      }}
    />
  );
}
