/**
 * The command bar (the plan's "Command bar" mockup): one Metal surface over
 * the page, never an HTML popup. Typing filters; Up and Down move, Enter
 * runs, Escape or a press outside closes (the shell's window keys).
 * Opened on the address (the sidebar's address, ❖L) it is where the page's
 * address is edited: it starts with the tab's whole address selected, so
 * typing replaces it and the arrows edit it, and Enter takes this tab there.
 * It keeps 16 px from the window's edges (600 px at most, 80 px down when
 * there's room): the field stays put and the results scroll, the selected
 * one always in view, so Enter never runs a row you can't see. Its look is
 * the CommandBar board's: a 24 px sheet, the field with its search icon and
 * Esc, pill rows (the selected one washed, its icon filled in the accent),
 * shortcuts as keycaps, and a foot that says the keys.
 */
import { ScrollView, Text, TextInput, type TextSelection, View, type ViewHandle } from "@mirinjs/metal";
import { useEffect, useRef, useState } from "react";
import type { GlassLook } from "../glass.ts";
import { over } from "../colour.ts";
import type { Platform } from "../platform.ts";
import { type CommandGroup, type CommandItem, commandItems } from "../state/commands.ts";
import { internalPage } from "../state/internal.ts";
import type { Action, BrowserState } from "../state/types.ts";
import { DARK_HIGH_CONTRAST, HEIGHT, RADIUS, SHADOW, SPACE, type Theme, TYPE, useTheme } from "../theme.ts";
import { useCopy } from "./clipboard.ts";
import { Icon } from "./icons.tsx";
import { Favicon, GlassTint, Keycaps, PAGE_ICONS, SpaceMark } from "./parts.tsx";
import { useFieldKeys } from "./field-keys.ts";
import { clamp, type Size, useSize } from "./size.ts";

/** The bar's widest, and the room it keeps from the window's edges. */
const WIDTH = 600;
const BAR_RADIUS = 24;
const EDGE = SPACE.lg;
/** The query field's height. */
const FIELD = 52;
/** The list's inside edge, and the foot's height (the keys). */
const LIST_PAD = 6;
const FOOT = 36;
const ROW = 42;

/** Where the bar goes in a window this size: how far down, how wide, and the most its results may take. */
export function commandFit(win: Size, mac = false): { top: number; width: number; results: number } {
  // 80 px down in a roomy window, closing to the 16 px edge in a short one.
  const top = clamp(Math.round((win.height - 480) / 2), mac ? 44 : EDGE, 80);
  const width = Math.min(WIDTH, win.width - 2 * EDGE);
  // The results take what is left under the field (and its line, the list's foot, the keys' line and foot, and the border).
  const results = Math.max(ROW, win.height - top - EDGE - FIELD - 1 - LIST_PAD - 1 - FOOT - 2);
  return { top, width, results };
}

/** Tint the selection to match the accent on the panel, including custom glass. */
export function selectedWash(look: GlassLook, theme: Theme): string {
  return look.backing ? theme.active : `${theme.accentInk}${look.ink.light ? "26" : "1A"}`;
}

/**
 * The selected row's fill and words: the wash with the active row's ink, or
 * in high contrast the theme's own active row (Sky night, black words), as the
 * sidebar draws it; the active ink is black there, which a wash can't carry.
 */
export function selectedLook(theme: Theme, wash: string): { fill: string; ink: string } {
  return theme.active === DARK_HIGH_CONTRAST.active ? { fill: theme.active, ink: theme.activeInk } : { fill: wash, ink: theme.activeInk };
}

export function CommandBar({
  state,
  dispatch,
  platform,
  look,
}: {
  state: BrowserState;
  dispatch: (action: Action) => void;
  platform: Platform;
  /** The raised surfaces' glass (`glassLook(…, true)`); its words take `useTheme()`'s ink for it. */
  look: GlassLook;
}): React.ReactElement | null {
  const theme = useTheme();
  const [win, onLayout] = useSize();
  const copy = useCopy();
  const command = state.command;
  if (!command) return null;
  const mac = platform === "mac";
  const { top, width, results } = commandFit(win, mac);
  const items = commandItems(state, platform);
  // An item that copies (a clean link) copies, then does its action.
  const run = (item: CommandItem): void => {
    if (item.copy !== undefined) copy(item.copy);
    dispatch(item.action);
  };
  const selected = Math.min(command.selected, Math.max(0, items.length - 1));
  let group: CommandGroup | null = null;
  return (
    <View occlude onLayout={onLayout} style={{ position: "absolute", top: 0, left: 0, right: 0, bottom: 0 }}>
      <View
        accessibilityLabel="Close the command bar"
        onPress={() => dispatch({ type: "closeCommand" })}
        style={{ position: "absolute", top: 0, left: 0, right: 0, bottom: 0, backgroundColor: theme.scrim }}
      />
      <View style={{ alignItems: "center", paddingTop: top }}>
        <View
          accessibilityRole="dialog"
          accessibilityLabel="Command bar"
          occlude
          // Thick glass with the sidebar's tint over it, or solid (`glass.ts`).
          material={look.material}
          materialTint={look.materialTint}
          style={{
            width,
            backgroundColor: theme.panel,
            borderRadius: BAR_RADIUS,
            borderWidth: 1,
            borderColor: theme.popLine,
            shadow: SHADOW.sheet,
            overflow: "hidden",
          }}
        >
          <GlassTint color={look.tint} radius={BAR_RADIUS - 1} />
          <Query
            query={command.query}
            selectAll={command.address}
            placeholder={placeholder(command)}
            onChange={(text) => dispatch({ type: "query", text })}
            onSubmit={() => {
              const item = items[selected];
              if (item) run(item);
            }}
          />
          <View style={{ height: 1, backgroundColor: theme.line }} />
          <ScrollView style={{ maxHeight: results, paddingLeft: LIST_PAD, paddingRight: LIST_PAD }}>
            {items.map((item, index) => {
              const header = item.group !== group ? item.group : null;
              group = item.group;
              return (
                <View key={item.id}>
                  {header ? (
                    <View style={{ paddingLeft: 10, paddingTop: 10, paddingBottom: SPACE.xs }}>
                      <Text style={{ fontSize: mac ? TYPE.caption : 11, fontWeight: "semibold", color: theme.mute }}>
                        {mac ? header : header.toUpperCase()}
                      </Text>
                    </View>
                  ) : null}
                  <Row item={item} mac={mac} selected={index === selected} wash={selectedWash(look, theme)} onPress={() => run(item)} />
                </View>
              );
            })}
          </ScrollView>
          <View style={{ height: LIST_PAD }} />
          <View
            style={{
              flexDirection: "row",
              alignItems: "center",
              gap: 6,
              height: FOOT,
              paddingHorizontal: SPACE.lg,
              borderTopWidth: 1,
              borderColor: theme.line,
              backgroundColor: mac ? undefined : theme.toolbar,
            }}
          >
            <Keycaps label="↑↓" mac={mac} whole={false} />
            <Text style={{ fontSize: TYPE.caption, color: theme.mute }}>move</Text>
            <View style={{ width: 10 }} />
            <Keycaps label={mac ? "↩" : "↵"} mac={mac} />
            <Text style={{ fontSize: TYPE.caption, color: theme.mute }}>run</Text>
            <View style={{ width: 10 }} />
            <Keycaps label="Esc" whole mac={mac} />
            <Text style={{ fontSize: TYPE.caption, color: theme.mute }}>close</Text>
          </View>
        </View>
      </View>
    </View>
  );
}

function placeholder(command: { newTab: boolean; address: boolean; mode: "go" | "move" | "cleaned" | "split" }): string {
  if (command.mode === "move") return "Move to a Space";
  if (command.mode === "split") return "Pick a tab to put beside this one";
  if (command.mode === "cleaned") return "Find a cleaned up tab to open again";
  if (command.address) return "Edit this page's address, or search";
  return command.newTab ? "Open a new tab: search or type an address" : "Search tabs, go somewhere, or do something";
}

/** The query's field: mounted with the bar, so an address opened in it starts all selected. */
function Query({
  query,
  selectAll,
  placeholder,
  onChange,
  onSubmit,
}: {
  query: string;
  selectAll: boolean;
  placeholder: string;
  onChange: (text: string) => void;
  onSubmit: () => void;
}): React.ReactElement {
  const theme = useTheme();
  const fieldKeys = useFieldKeys();
  const [selection, setSelection] = useState<TextSelection>(() =>
    selectAll ? { start: 0, end: query.length } : { start: query.length, end: query.length },
  );
  // The query can grow from outside the field (keys typed before it took focus): the caret follows.
  const reported = useRef(query);
  useEffect(() => {
    if (query === reported.current) return;
    reported.current = query;
    setSelection({ start: query.length, end: query.length });
  }, [query]);
  return (
    <View style={{ flexDirection: "row", alignItems: "center", gap: SPACE.md, height: FIELD, paddingLeft: 18, paddingRight: SPACE.lg }}>
      <Icon name="search" size={20} color={theme.mute} />
      <TextInput
      value={query}
      autoFocus
      selection={selection}
      onSelectionChange={setSelection}
      placeholder={placeholder}
      onChangeText={(text) => {
        reported.current = text;
        onChange(text);
      }}
      onSubmitEditing={onSubmit}
      onKeyPress={fieldKeys}
      style={{
        flex: 1,
        height: FIELD,
        fontSize: TYPE.reading,
        color: theme.ink,
        placeholderColor: theme.mute,
        backgroundColor: "#00000000",
        borderColor: "#00000000",
        focusBorderColor: "#00000000",
      }}
    />
    </View>
  );
}

function Row({
  item,
  mac,
  selected,
  wash,
  onPress,
}: {
  item: CommandItem;
  mac: boolean;
  selected: boolean;
  /** The selected row's fill (`selectedWash`). */
  wash: string;
  onPress: () => void;
}): React.ReactElement {
  const theme = useTheme();
  // The selected row scrolls into view as the arrows move it (a no-op when it shows).
  const ref = useRef<ViewHandle>(null);
  useEffect(() => {
    if (selected) ref.current?.scrollIntoView();
  }, [selected]);
  const chosen = selectedLook(theme, wash);
  const ground = selected ? over(chosen.fill, theme.panel) : theme.panel;
  const high = selected && chosen.fill === DARK_HIGH_CONTRAST.active;
  const page = item.tab && internalPage(item.tab.url);
  return (
    <View
      ref={ref}
      accessibilityRole="button"
      accessibilityLabel={item.tab && item.space ? `${item.label}, ${item.space.name}` : item.label}
      accessibilityState={{ selected }}
      onPress={onPress}
      style={{
        flexDirection: "row",
        alignItems: "center",
        gap: SPACE.md,
        height: ROW,
        paddingHorizontal: SPACE.md,
        borderRadius: ROW / 2,
        backgroundColor: selected ? chosen.fill : undefined,
        hoverBackgroundColor: selected ? undefined : theme.panelHover,
      }}
    >
      <View style={{ width: 24, alignItems: "center", flexShrink: 0 }}>
        {page ? (
          <Icon name={PAGE_ICONS[page]} size={18} color={high ? chosen.ink : theme.accentInk} weight="fill" />
        ) : item.tab ? (
          <Favicon favicon={item.tab.favicon} />
        ) : item.space ? (
          <SpaceMark space={item.space} size={20} ground={ground} />
        ) : (
          <Icon
            name={item.icon ?? "globe"}
            size={mac ? 18 : 20}
            color={high ? chosen.ink : selected ? theme.accentInk : theme.mute}
            weight={selected ? "fill" : mac ? "bold" : "regular"}
          />
        )}
      </View>
      <View style={{ flex: 1 }}>
        <Text numberOfLines={1} style={{ fontSize: TYPE.body, fontWeight: selected ? "semibold" : "normal", color: selected ? chosen.ink : theme.ink }}>
          {item.label}
        </Text>
      </View>
      {item.tab && item.space ? <SpaceMark space={item.space} size={14} ground={ground} /> : null}
      {item.detail ? (
        isShortcut(item.detail) ? (
          <Keycaps label={item.detail} mac={mac} />
        ) : (
          <Text style={{ fontSize: TYPE.caption, color: high ? chosen.ink : theme.mute }}>{item.detail}</Text>
        )
      ) : null}
    </View>
  );
}

/** A row's detail that is a shortcut ("❖T", "⌃⇧N", "Ctrl+T"), drawn as keycaps; anything else is words. */
export function isShortcut(detail: string): boolean {
  return /^[❖⌘⌃⇧⌥]+[^\s]{1,3}$/u.test(detail) || /^(Ctrl|Alt|Shift)\+/.test(detail);
}
