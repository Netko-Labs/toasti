/**
 * The command bar (the plan's "Command bar" mockup): one Metal surface over
 * the page, never an HTML popup. Typing filters; Up and Down move, Enter
 * runs, Escape or a press outside closes (the shell's window keys).
 * Opened on the address (the sidebar's address, ❖L) it is where the page's
 * address is edited: it starts with the tab's whole address selected, so
 * typing replaces it and the arrows edit it, and Enter takes this tab there.
 */
import { Text, TextInput, type TextSelection, View } from "@mirinjs/metal";
import { useEffect, useRef, useState } from "react";
import type { GlassLook } from "../glass.ts";
import { tileColor } from "../palette.ts";
import type { Platform } from "../platform.ts";
import { type CommandGroup, type CommandItem, commandItems } from "../state/commands.ts";
import type { Action, BrowserState } from "../state/types.ts";
import { HEIGHT, RADIUS, SHADOW, SPACE, TYPE, useTheme } from "../theme.ts";
import { Icon } from "./icons.tsx";
import { Favicon, GlassTint, SpaceTile } from "./parts.tsx";
import { useFieldKeys } from "./field-keys.ts";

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
  const command = state.command;
  if (!command) return null;
  const items = commandItems(state, platform);
  const selected = Math.min(command.selected, Math.max(0, items.length - 1));
  let group: CommandGroup | null = null;
  return (
    <View style={{ position: "absolute", top: 0, left: 0, right: 0, bottom: 0 }}>
      <View
        accessibilityLabel="Close the command bar"
        onPress={() => dispatch({ type: "closeCommand" })}
        style={{ position: "absolute", top: 0, left: 0, right: 0, bottom: 0, backgroundColor: theme.scrim }}
      />
      <View style={{ alignItems: "center", paddingTop: 80 }}>
        <View
          accessibilityRole="dialog"
          accessibilityLabel="Command bar"
          // Thick glass with the sidebar's tint over it, or solid (`glass.ts`).
          material={look.material}
          materialTint={look.materialTint}
          style={{
            width: 600,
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
                <Row item={item} selected={index === selected} onPress={() => dispatch(item.action)} />
              </View>
            );
          })}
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
        height: 52,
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

function Row({ item, selected, onPress }: { item: CommandItem; selected: boolean; onPress: () => void }): React.ReactElement {
  const theme = useTheme();
  return (
    <View
      accessibilityRole="button"
      accessibilityLabel={item.label}
      onPress={onPress}
      style={{
        flexDirection: "row",
        alignItems: "center",
        gap: SPACE.md,
        height: HEIGHT.row,
        marginLeft: SPACE.xs,
        marginRight: SPACE.xs,
        paddingHorizontal: SPACE.md,
        borderRadius: RADIUS.control,
        backgroundColor: selected ? theme.accentWash : undefined,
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
        <Text numberOfLines={1} style={{ fontSize: TYPE.body, color: selected ? theme.activeInk : theme.ink }}>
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
