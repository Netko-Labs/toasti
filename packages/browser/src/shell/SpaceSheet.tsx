/**
 * The sheet that makes or edits a Space (the owner's picks; the SpaceNew
 * board): its icon and name side by side, an icon grid with a search, the
 * nine colours (or a custom `#RRGGBB`), and whether it cleans up idle
 * tabs. Until an icon is picked, the name suggests one (`guessSpaceIcon`).
 * Edited, it can be deleted (asked first: its tabs go to Cleaned up).
 * Every change is in the draft (`BrowserState.overlay`) until Save.
 */
import { Text, TextInput, View } from "@mirinjs/metal";
import { useState } from "react";
import type { GlassLook } from "../glass.ts";
import { colorName, isSpaceColor, SPACE_PALETTE, spaceInk } from "../palette.ts";
import { type Platform, spaceKeyLabel } from "../platform.ts";
import { guessSpaceIcon, searchSpaceIcons } from "../state/space-icons.ts";
import type { Action, BrowserState, CleanupAfter, SpaceDraft, SpaceIcon } from "../state/types.ts";
import { HEIGHT, LIGHT, RADIUS, SHADOW, SPACE, TYPE, useTheme } from "../theme.ts";
import { Icon } from "./icons.tsx";
import { GlassTint, SheetButton, surfaceIsDark } from "./parts.tsx";
import { useFieldKeys } from "./field-keys.ts";

type Dispatch = (action: Action) => void;

const CLEANUPS: readonly { value: CleanupAfter; label: string }[] = [
  { value: "off", label: "Never" },
  { value: "12h", label: "12 hours" },
  { value: "1d", label: "1 day" },
  { value: "1w", label: "1 week" },
];
/** The grid: eight across, five rows; the search reaches the rest. */
const COLUMNS = 8;
const SHOWN = COLUMNS * 5;
const CELL = 38;
/** A grid slot: the sheet's inside (356 less its padding and border) in eight. */
const SLOT = 40;
const SWATCH = 24;

/** The icons the grid shows: the search's answers, with the one picked first when it would be left out. */
export function gridIcons(query: string, picked: SpaceIcon): SpaceIcon[] {
  const found = searchSpaceIcons(query);
  const shown = found.slice(0, SHOWN);
  if (query.trim() === "" && !shown.includes(picked)) return [picked, ...shown.slice(0, SHOWN - 1)];
  return shown;
}

export function SpaceSheet({
  draft,
  state,
  dispatch,
  look,
  platform,
}: {
  draft: SpaceDraft;
  state: BrowserState;
  dispatch: Dispatch;
  look: GlassLook;
  platform: Platform;
}): React.ReactElement {
  const theme = useTheme();
  const fieldKeys = useFieldKeys();
  const [query, setQuery] = useState("");
  const change = (part: Partial<SpaceDraft>): void => dispatch({ type: "draft", change: part });
  const editing = draft.space === null ? undefined : state.spaces.find((space) => space.id === draft.space);
  // The last of your Spaces stays.
  const mine = state.spaces.filter((space) => !space.agent);
  const deletable = editing !== undefined && mine.length > 1;
  const custom = !SPACE_PALETTE.some((entry) => entry.id === draft.color);
  const icon = draft.icon ?? guessSpaceIcon(draft.name);
  const dark = surfaceIsDark(theme);
  const ink = spaceInk(draft.color, dark, theme.panel);
  const previewInk = spaceInk(draft.color, dark, theme.panelHover);
  const icons = gridIcons(query, icon);
  // ⌃1–9 open your Spaces in order; a new one goes last of yours.
  const place = editing ? mine.indexOf(editing) + 1 : mine.length + 1;
  return (
    <View style={{ position: "absolute", top: 0, left: 0, right: 0, bottom: 0, alignItems: "center", justifyContent: "center" }}>
      <View
        accessibilityRole="dialog"
        accessibilityLabel={editing ? `Edit ${editing.name}` : "New Space"}
        occlude
        material={look.material}
        materialTint={look.materialTint}
        style={{
          width: 356,
          padding: SPACE.lg,
          gap: SPACE.md,
          borderRadius: RADIUS.sheet,
          borderWidth: 1,
          borderColor: theme.popLine,
          backgroundColor: look.solid,
          shadow: SHADOW.sheet,
        }}
      >
        <GlassTint color={look.tint} radius={RADIUS.sheet - 1} />
        <View style={{ flexDirection: "row", alignItems: "center", gap: SPACE.md }}>
          <View
            accessibilityLabel={`Icon: ${icon}`}
            style={{ width: 48, height: 48, flexShrink: 0, borderRadius: 24, alignItems: "center", justifyContent: "center", backgroundColor: theme.panelHover }}
          >
            <Icon name={icon} size={26} color={previewInk} weight="fill" />
          </View>
          <TextInput
            value={draft.name}
            autoFocus
            accessibilityLabel="Name"
            placeholder={editing ? "Name" : "Name your Space"}
            onChangeText={(name) => change({ name })}
            onSubmitEditing={() => dispatch({ type: "saveSpace" })}
            onKeyPress={fieldKeys}
            style={{
              flex: 1,
              height: 44,
              fontSize: 15,
              color: theme.ink,
              placeholderColor: theme.mute,
              backgroundColor: theme.panelHover,
              paddingLeft: SPACE.lg,
              paddingRight: SPACE.lg,
              borderRadius: 22,
              borderColor: "#00000000",
              focusBorderColor: previewInk,
            }}
          />
        </View>
        <Label text="Icon">
          <View style={{ flexDirection: "row", alignItems: "center", height: 26, width: 132, paddingLeft: SPACE.sm, gap: 6, borderRadius: 13, backgroundColor: theme.panelHover }}>
            <Icon name="search" size={13} color={theme.mute} />
            <TextInput
              value={query}
              accessibilityLabel="Search icons"
              placeholder="Search icons"
              onChangeText={setQuery}
              onKeyPress={fieldKeys}
              style={{ flex: 1, height: 26, fontSize: TYPE.caption, color: theme.ink, placeholderColor: theme.mute, backgroundColor: "#00000000", borderColor: "#00000000" }}
            />
          </View>
        </Label>
        <View style={{ flexDirection: "row", flexWrap: "wrap", rowGap: 2, minHeight: (CELL + 2) * 5 - 2 }}>
          {icons.length === 0 ? (
            <View style={{ padding: SPACE.sm }}>
              <Text style={{ fontSize: TYPE.row, color: theme.mute }}>No icon is called that.</Text>
            </View>
          ) : (
            icons.map((name) => {
              const on = name === icon;
              return (
                <View key={name} style={{ width: SLOT, alignItems: "center" }}>
                  <View
                    accessibilityRole="radio"
                    accessibilityLabel={`Icon ${name}`}
                    accessibilityState={{ checked: on }}
                    onPress={() => change({ icon: name })}
                    style={{
                      width: CELL,
                      height: CELL,
                      flexShrink: 0,
                      borderRadius: CELL / 2,
                      alignItems: "center",
                      justifyContent: "center",
                      borderWidth: 2,
                      borderColor: on ? ink : "#00000000",
                      backgroundColor: on ? theme.panelHover : undefined,
                      hoverBackgroundColor: on ? undefined : theme.panelHover,
                    }}
                  >
                    <Icon name={name} size={20} color={on ? previewInk : theme.mute} weight={on ? "fill" : "regular"} />
                  </View>
                </View>
              );
            })
          )}
        </View>
        <Label text="Colour">
          <Text style={{ fontSize: TYPE.caption, color: theme.ink }}>{colorName(draft.color)}</Text>
        </Label>
        <View style={{ flexDirection: "row", justifyContent: "space-between", paddingHorizontal: 3 }}>
          {SPACE_PALETTE.map((entry) => (
            <Swatch
              key={entry.id}
              label={entry.name}
              color={spaceInk(entry.id, dark, theme.panel)}
              on={draft.color === entry.id}
              onPress={() => change({ color: entry.id, custom: null })}
            />
          ))}
        </View>
        <View style={{ flexDirection: "row", alignItems: "center", gap: SPACE.sm }}>
          <View style={{ flex: 1 }}>
            <Text style={{ fontSize: TYPE.caption, fontWeight: "semibold", color: theme.mute }}>Or your own</Text>
          </View>
          <TextInput
            value={draft.custom ?? (custom ? draft.color : "")}
            placeholder="#RRGGBB"
            accessibilityLabel="Custom colour"
            onKeyPress={fieldKeys}
            onChangeText={(text) => {
              const hex = text.trim().startsWith("#") ? text.trim() : `#${text.trim()}`;
              change(isSpaceColor(hex) && /^#[0-9a-f]{6}$/i.test(hex) ? { custom: text, color: hex.toUpperCase() } : { custom: text });
            }}
            style={{
              width: 92,
              height: 28,
              fontSize: TYPE.row,
              color: theme.ink,
              placeholderColor: theme.mute,
              backgroundColor: theme.panelHover,
              paddingLeft: SPACE.md,
              paddingRight: SPACE.sm,
              borderRadius: RADIUS.control,
              borderColor: custom ? previewInk : "#00000000",
              focusBorderColor: previewInk,
            }}
          />
        </View>
        <Label text="Clean up tabs left unseen for" />
        <View style={{ flexDirection: "row", padding: 2, gap: 2, borderRadius: RADIUS.control, backgroundColor: theme.panelHover }}>
          {CLEANUPS.map((entry) => {
            const on = draft.cleanup === entry.value;
            return (
              <View
                key={entry.value}
                accessibilityRole="radio"
                accessibilityLabel={`Clean up: ${entry.label}`}
                accessibilityState={{ checked: on }}
                onPress={() => change({ cleanup: entry.value })}
                style={{
                  flex: 1,
                  height: HEIGHT.small,
                  borderRadius: RADIUS.chip,
                  alignItems: "center",
                  justifyContent: "center",
                  backgroundColor: on ? (dark ? theme.panel : LIGHT.card) : undefined,
                  hoverBackgroundColor: on ? undefined : theme.fieldHover,
                  shadow: on ? SHADOW.lift : undefined,
                }}
              >
                <Text style={{ fontSize: TYPE.row, color: on ? theme.ink : theme.mute }}>{entry.label}</Text>
              </View>
            );
          })}
        </View>
        <View style={{ flexDirection: "row", alignItems: "center", gap: SPACE.sm, marginTop: SPACE.xs }}>
          {deletable && editing ? (
            <SheetButton label="Delete…" onPress={() => dispatch({ type: "askDeleteSpace", space: editing.id })} />
          ) : place <= 9 ? (
            <Text style={{ fontSize: TYPE.caption, color: theme.mute }}>{`${spaceKeyLabel(platform, place)} will open it`}</Text>
          ) : null}
          <View style={{ flex: 1 }} />
          <SheetButton label="Cancel" onPress={() => dispatch({ type: "closeOverlay" })} />
          <SheetButton
            label={editing ? "Save" : "Create Space"}
            kind="primary"
            enabled={draft.name.trim().length > 0}
            onPress={() => dispatch({ type: "saveSpace" })}
          />
        </View>
      </View>
    </View>
  );
}

function Label({ text, children }: { text: string; children?: React.ReactNode }): React.ReactElement {
  const theme = useTheme();
  return (
    <View style={{ flexDirection: "row", alignItems: "center", minHeight: 20, gap: SPACE.sm }}>
      <View style={{ flex: 1 }}>
        <Text style={{ fontSize: TYPE.caption, fontWeight: "semibold", color: theme.mute }}>{text}</Text>
      </View>
      {children}
    </View>
  );
}

function Swatch({ label, color, on, onPress }: { label: string; color: string; on: boolean; onPress: () => void }): React.ReactElement {
  const theme = useTheme();
  // The ring stands 2 px off the dot, in the dot's colour (the SpaceNew board).
  return (
    <View
      accessibilityRole="radio"
      accessibilityLabel={label}
      accessibilityState={{ checked: on }}
      onPress={onPress}
      style={{
        width: SWATCH + 8,
        height: SWATCH + 8,
        flexShrink: 0,
        borderRadius: (SWATCH + 8) / 2,
        borderWidth: 2,
        borderColor: on ? color : "#00000000",
        padding: 2,
      }}
    >
      <View style={{ flex: 1, borderRadius: SWATCH, backgroundColor: color, borderWidth: 0, borderColor: theme.panel }} />
    </View>
  );
}
