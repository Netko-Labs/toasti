/**
 * The sheet that makes or edits a Space (the owner's picks): its name, its
 * tile (the name's letter, or a line icon), its colour (the palettes, or a
 * custom `#RRGGBB`), and whether it cleans up idle tabs. Edited, it can be
 * deleted (asked first: its tabs go to Cleaned up). Every change is in the
 * draft (`BrowserState.overlay`) until Save.
 */
import { Text, TextInput, View } from "@mirinjs/metal";
import type { GlassLook } from "../glass.ts";
import { isSpaceColor, PALETTE, tileColor } from "../palette.ts";
import type { Action, BrowserState, CleanupAfter, SpaceDraft, SpaceIcon } from "../state/types.ts";
import { HEIGHT, RADIUS, SHADOW, SPACE, TYPE, useTheme } from "../theme.ts";
import { Icon } from "./icons.tsx";
import { GlassTint, SheetButton, SpaceTile } from "./parts.tsx";
import { useFieldKeys } from "./field-keys.ts";

type Dispatch = (action: Action) => void;

const ICONS: readonly SpaceIcon[] = ["home", "bag", "book", "code", "plane", "star", "cart", "leaf"];
const CLEANUPS: readonly { value: CleanupAfter; label: string }[] = [
  { value: "off", label: "Never" },
  { value: "12h", label: "12 hours" },
  { value: "1d", label: "1 day" },
  { value: "1w", label: "1 week" },
];
const CHOICE = 30;

export function SpaceSheet({
  draft,
  state,
  dispatch,
  look,
}: {
  draft: SpaceDraft;
  state: BrowserState;
  dispatch: Dispatch;
  look: GlassLook;
}): React.ReactElement {
  const theme = useTheme();
  const fieldKeys = useFieldKeys();
  const change = (part: Partial<SpaceDraft>): void => dispatch({ type: "draft", change: part });
  const editing = draft.space === null ? undefined : state.spaces.find((space) => space.id === draft.space);
  // The last of your Spaces stays.
  const deletable = editing !== undefined && state.spaces.filter((space) => !space.agent).length > 1;
  const custom = !PALETTE.some((entry) => entry.id === draft.color);
  const letter = (draft.name.trim()[0] ?? "?").toUpperCase();
  return (
    <View style={{ position: "absolute", top: 0, left: 0, right: 0, bottom: 0, alignItems: "center", justifyContent: "center" }}>
      <View
        accessibilityRole="dialog"
        accessibilityLabel={editing ? `Edit ${editing.name}` : "New Space"}
        occlude
        material={look.material}
        materialTint={look.materialTint}
        style={{
          width: 420,
          padding: SPACE.xl,
          gap: SPACE.lg,
          borderRadius: RADIUS.sheet,
          borderWidth: 1,
          borderColor: theme.popLine,
          backgroundColor: look.solid,
          shadow: SHADOW.sheet,
        }}
      >
        <GlassTint color={look.tint} radius={RADIUS.sheet - 1} />
        <View style={{ flexDirection: "row", alignItems: "center", gap: SPACE.md }}>
          <SpaceTile space={{ name: draft.name || "?", color: draft.color, icon: draft.icon }} size={32} />
          <Text style={{ fontSize: TYPE.sheet, fontWeight: "semibold", fontFamily: "display", color: theme.ink }}>
            {editing ? "Edit Space" : draft.tabs.length > 0 ? `New Space with ${draft.tabs.length === 1 ? "this tab" : `${draft.tabs.length} tabs`}` : "New Space"}
          </Text>
        </View>
        <Field label="Name">
          <TextInput
            value={draft.name}
            autoFocus
            placeholder="Work, Home, a trip…"
            onChangeText={(name) => change({ name })}
            onSubmitEditing={() => dispatch({ type: "saveSpace" })}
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
        </Field>
        <Field label="Icon">
          <View style={{ flexDirection: "row", flexWrap: "wrap", gap: SPACE.xs }}>
            <Choice label={`The letter ${letter}`} on={draft.icon === null} onPress={() => change({ icon: null })}>
              <Text style={{ fontSize: TYPE.body, fontWeight: "bold", color: theme.ink }}>{letter}</Text>
            </Choice>
            {ICONS.map((icon) => (
              <Choice key={icon} label={`Icon ${icon}`} on={draft.icon === icon} onPress={() => change({ icon })}>
                <Icon name={icon} size={16} color={theme.ink} />
              </Choice>
            ))}
          </View>
        </Field>
        <Field label="Colour">
          <View style={{ flexDirection: "row", flexWrap: "wrap", gap: SPACE.xs, alignItems: "center" }}>
            {PALETTE.map((entry) => (
              <Swatch
                key={entry.id}
                label={entry.name}
                color={tileColor(entry.id)}
                on={draft.color === entry.id}
                onPress={() => change({ color: entry.id, custom: null })}
              />
            ))}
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
                height: CHOICE,
                fontSize: TYPE.row,
                color: theme.ink,
                placeholderColor: theme.mute,
                backgroundColor: theme.field,
                paddingLeft: SPACE.sm,
                paddingRight: SPACE.sm,
                borderRadius: RADIUS.control,
                borderColor: custom ? theme.focus : theme.line,
                focusBorderColor: theme.focus,
              }}
            />
          </View>
        </Field>
        <Field label="Clean up tabs left unseen for">
          <View style={{ flexDirection: "row", padding: 2, gap: 2, borderRadius: RADIUS.control, backgroundColor: theme.field }}>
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
                    backgroundColor: on ? theme.panel : undefined,
                    hoverBackgroundColor: on ? undefined : theme.fieldHover,
                    shadow: on ? SHADOW.lift : undefined,
                  }}
                >
                  <Text style={{ fontSize: TYPE.row, color: on ? theme.ink : theme.mute }}>{entry.label}</Text>
                </View>
              );
            })}
          </View>
        </Field>
        <View style={{ flexDirection: "row", gap: SPACE.sm, marginTop: SPACE.sm }}>
          {deletable && editing ? (
            <SheetButton label="Delete…" onPress={() => dispatch({ type: "askDeleteSpace", space: editing.id })} />
          ) : null}
          <View style={{ flex: 1 }} />
          <SheetButton label="Cancel" onPress={() => dispatch({ type: "closeOverlay" })} />
          <SheetButton
            label={editing ? "Save" : "Make Space"}
            kind="primary"
            enabled={draft.name.trim().length > 0}
            onPress={() => dispatch({ type: "saveSpace" })}
          />
        </View>
      </View>
    </View>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }): React.ReactElement {
  const theme = useTheme();
  return (
    <View style={{ gap: SPACE.sm }}>
      <Text style={{ fontSize: TYPE.caption, fontWeight: "semibold", color: theme.mute }}>{label}</Text>
      {children}
    </View>
  );
}

function Choice({
  label,
  on,
  onPress,
  children,
}: {
  label: string;
  on: boolean;
  onPress: () => void;
  children: React.ReactNode;
}): React.ReactElement {
  const theme = useTheme();
  return (
    <View
      accessibilityRole="radio"
      accessibilityLabel={label}
      accessibilityState={{ checked: on }}
      onPress={onPress}
      style={{
        width: CHOICE + 6,
        height: CHOICE + 6,
        flexShrink: 0,
        borderRadius: RADIUS.control,
        alignItems: "center",
        justifyContent: "center",
        borderWidth: 2,
        borderColor: on ? theme.focus : "#00000000",
        backgroundColor: theme.field,
        hoverBackgroundColor: theme.fieldHover,
      }}
    >
      {children}
    </View>
  );
}

function Swatch({ label, color, on, onPress }: { label: string; color: string; on: boolean; onPress: () => void }): React.ReactElement {
  const theme = useTheme();
  return (
    <View
      accessibilityRole="radio"
      accessibilityLabel={label}
      accessibilityState={{ checked: on }}
      onPress={onPress}
      style={{
        width: CHOICE,
        height: CHOICE,
        flexShrink: 0,
        borderRadius: CHOICE / 2,
        borderWidth: 2,
        borderColor: on ? theme.focus : "#00000000",
        padding: 3,
      }}
    >
      <View style={{ flex: 1, borderRadius: CHOICE, backgroundColor: color }} />
    </View>
  );
}
