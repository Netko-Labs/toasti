/**
 * The command bar (the plan's "Command bar" mockup): one Metal surface over
 * the page, never an HTML popup. Typing filters; Up and Down move, Enter
 * runs, Escape or a press outside closes (the shell's window keys).
 * Opened on the address (the sidebar's address, ❖L) it is where the page's
 * address is edited: it starts with the tab's whole address selected, so
 * typing replaces it and the arrows edit it, and Enter takes this tab there.
 * It keeps 16 px from the window's edges (600 px at most, 80 px down when
 * there's room): the field stays put and the results scroll, the selected
 * one always in view, so Enter never runs a row you can't see.
 */
import { ScrollView, Text, TextInput, type TextSelection, View, type ViewHandle } from "@mirinjs/metal";
import { useEffect, useRef, useState } from "react";
import type { GlassLook } from "../glass.ts";
import { tileColor } from "../palette.ts";
import type { Platform } from "../platform.ts";
import { type CommandGroup, type CommandItem, commandItems } from "../state/commands.ts";
import type { Action, BrowserState } from "../state/types.ts";
import { DARK_HIGH_CONTRAST, HEIGHT, LIGHT, RADIUS, SHADOW, SPACE, type Theme, TYPE, useTheme } from "../theme.ts";
import { Icon } from "./icons.tsx";
import { Favicon, GlassTint, SpaceTile } from "./parts.tsx";
import { useFieldKeys } from "./field-keys.ts";
import { clamp, type Size, useSize } from "./size.ts";

/** The bar's widest, and the room it keeps from the window's edges. */
const WIDTH = 600;
const EDGE = SPACE.lg;
/** The query field's height. */
const FIELD = 52;

/** Where the bar goes in a window this size: how far down, how wide, and the most its results may take. */
export function commandFit(win: Size): { top: number; width: number; results: number } {
  // 80 px down in a roomy window, closing to the 16 px edge in a short one.
  const top = clamp(Math.round((win.height - 480) / 2), EDGE, 80);
  const width = Math.min(WIDTH, win.width - 2 * EDGE);
  // The results take what is left under the field (and its line, and the bar's foot and border).
  const results = Math.max(HEIGHT.row, win.height - top - EDGE - FIELD - 1 - SPACE.xs - 2);
  return { top, width, results };
}

/**
 * The selected row's fill. On a bar that takes dark words the theme's wash
 * is the sidebar's white pill, which vanishes on the bar's white: there it
 * is Toasti blue's wash, as the design review drew it. On a bar that takes
 * light words the theme's wash shows.
 */
export function selectedWash(look: GlassLook, themeWash: string): string {
  return look.ink.light ? themeWash : LIGHT.accentWash;
}

/**
 * High contrast's selected row (design review, hc-selection): graphite with
 * light words and the theme's 2 px yellow outline inside it (`activeRing`,
 * set only in high contrast), never black words on yellow or on a wash.
 * Its fill and words are high contrast's own, whichever ink the bar's
 * glass takes.
 */
export function selectedLook(theme: Theme, wash: string): { fill: string; ink: string; ring: string | undefined } {
  return theme.activeRing
    ? { fill: DARK_HIGH_CONTRAST.active ?? theme.active, ink: DARK_HIGH_CONTRAST.activeInk ?? theme.activeInk, ring: theme.activeRing }
    : { fill: wash, ink: theme.activeInk, ring: undefined };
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
  const command = state.command;
  if (!command) return null;
  const { top, width, results } = commandFit(win);
  const items = commandItems(state, platform);
  const selected = Math.min(command.selected, Math.max(0, items.length - 1));
  let group: CommandGroup | null = null;
  return (
    <View onLayout={onLayout} style={{ position: "absolute", top: 0, left: 0, right: 0, bottom: 0 }}>
      <View
        accessibilityLabel="Close the command bar"
        onPress={() => dispatch({ type: "closeCommand" })}
        style={{ position: "absolute", top: 0, left: 0, right: 0, bottom: 0, backgroundColor: theme.scrim }}
      />
      <View style={{ alignItems: "center", paddingTop: top }}>
        <View
          accessibilityRole="dialog"
          accessibilityLabel="Command bar"
          // Thick glass with the sidebar's tint over it, or solid (`glass.ts`).
          material={look.material}
          materialTint={look.materialTint}
          style={{
            width,
            backgroundColor: theme.panel,
            borderRadius: RADIUS.card,
            borderWidth: 1,
            borderColor: theme.popLine,
            shadow: SHADOW.pop,
            overflow: "hidden",
            paddingBottom: SPACE.xs,
          }}
        >
          <GlassTint color={look.tint} radius={RADIUS.card - 1} />
          <Query
            query={command.query}
            selectAll={command.address}
            placeholder={placeholder(command)}
            onChange={(text) => dispatch({ type: "query", text })}
            onSubmit={() => {
              const item = items[selected];
              if (item) dispatch(item.action);
            }}
          />
          <View style={{ height: 1, backgroundColor: theme.line }} />
          <ScrollView style={{ maxHeight: results }}>
            {items.map((item, index) => {
              const header = item.group !== group ? item.group : null;
              group = item.group;
              return (
                <View key={item.id}>
                  {header ? (
                    <View style={{ paddingLeft: SPACE.lg, paddingTop: SPACE.sm, paddingBottom: SPACE.xs }}>
                      <Text style={{ fontSize: TYPE.caption, fontWeight: "semibold", color: theme.mute }}>{header}</Text>
                    </View>
                  ) : null}
                  <Row item={item} selected={index === selected} wash={selectedWash(look, theme.accentWash)} onPress={() => dispatch(item.action)} />
                </View>
              );
            })}
          </ScrollView>
        </View>
      </View>
    </View>
  );
}

function placeholder(command: { newTab: boolean; address: boolean; mode: "go" | "move" | "cleaned" }): string {
  if (command.mode === "move") return "Move to a Space";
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
        height: FIELD,
        fontSize: TYPE.reading,
        color: theme.ink,
        placeholderColor: theme.mute,
        backgroundColor: theme.inset,
        paddingLeft: SPACE.lg,
        paddingRight: SPACE.lg,
        borderColor: theme.inset,
        focusBorderColor: theme.inset,
      }}
    />
  );
}

function Row({
  item,
  selected,
  wash,
  onPress,
}: {
  item: CommandItem;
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
  const ring = selected ? chosen.ring : undefined;
  return (
    <View
      ref={ref}
      accessibilityRole="button"
      accessibilityLabel={item.label}
      accessibilityState={{ selected }}
      onPress={onPress}
      style={{
        flexDirection: "row",
        alignItems: "center",
        gap: SPACE.md,
        height: HEIGHT.row,
        marginLeft: SPACE.xs,
        marginRight: SPACE.xs,
        // The outline takes its 2 px from the padding, so the row's words don't move.
        paddingHorizontal: ring ? SPACE.md - 2 : SPACE.md,
        borderRadius: RADIUS.control,
        backgroundColor: selected ? chosen.fill : undefined,
        borderWidth: ring ? 2 : 0,
        borderColor: ring,
        hoverBackgroundColor: selected ? undefined : theme.field,
      }}
    >
      {item.tab ? (
        <Favicon favicon={item.tab.favicon} />
      ) : item.space ? (
        <SpaceTile space={item.space} size={18} />
      ) : (
        <Icon name={item.icon ?? "globe"} size={16} color={theme.mute} />
      )}
      <View style={{ flex: 1 }}>
        <Text numberOfLines={1} style={{ fontSize: TYPE.body, color: selected ? chosen.ink : theme.ink }}>
          {item.label}
        </Text>
      </View>
      {item.tab && item.space ? (
        <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: item.space.agent ? theme.agent : tileColor(item.space.color) }} />
      ) : null}
      {item.detail ? <Text style={{ fontSize: TYPE.caption, color: theme.mute }}>{item.detail}</Text> : null}
    </View>
  );
}
