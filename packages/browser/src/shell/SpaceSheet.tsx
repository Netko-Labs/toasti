/**
 * The sheet that makes or edits a Space (the owner's picks; the SpaceNew
 * board): its icon and name side by side, an icon grid with a search, the
 * nine colours (or a custom `#RRGGBB`), and whether it cleans up idle
 * tabs. Until an icon is picked, the name suggests one (`guessSpaceIcon`).
 * Edited, it can be deleted (asked first: its tabs go to Cleaned up).
 * Every change is in the draft (`BrowserState.overlay`) until Save.
 */
import { ScrollView, Text, TextInput, View } from "@mirinjs/metal";
import { useState } from "react";
import { spaceInk } from "../palette.ts";
import { type Platform, spaceKeyLabel } from "../platform.ts";
import { guessSpaceIcon } from "../state/space-icons.ts";
import type { Action, BrowserState, CleanupAfter, SpaceDraft } from "../state/types.ts";
import { HEIGHT, LIGHT, RADIUS, SHADOW, SPACE, TYPE, useTheme } from "../theme.ts";
import { Icon } from "./icons.tsx";
import { IconGrid } from "./IconGrid.tsx";
import { SpaceColours } from "./SpaceColours.tsx";
import { SheetButton, surfaceIsDark } from "./parts.tsx";
import { useFieldKeys } from "./field-keys.ts";

type Dispatch = (action: Action) => void;

const CLEANUPS: readonly { value: CleanupAfter; label: string }[] = [
  { value: "off", label: "Never" },
  { value: "12h", label: "12 hours" },
  { value: "1d", label: "1 day" },
  { value: "1w", label: "1 week" },
];

export function SpaceSheet({
  draft,
  state,
  dispatch,
  height,
  platform,
}: {
  draft: SpaceDraft;
  state: BrowserState;
  dispatch: Dispatch;
  height: number;
  platform: Platform;
}): React.ReactElement {
  const theme = useTheme();
  const fieldKeys = useFieldKeys();
  const [page, setPage] = useState<"Details" | "Colours">("Details");
  const change = (part: Partial<SpaceDraft>): void => dispatch({ type: "draft", change: part });
  const editing = draft.space === null ? undefined : state.spaces.find((space) => space.id === draft.space);
  // The last of your Spaces stays.
  const mine = state.spaces.filter((space) => !space.agent);
  const deletable = editing !== undefined && mine.length > 1;
  const icon = draft.icon ?? guessSpaceIcon(draft.name);
  const dark = surfaceIsDark(theme);
  const ink = spaceInk(draft.color, dark, theme.panel);
  const previewInk = spaceInk(draft.color, dark, theme.panelHover);
  // ⌃1–9 open your Spaces in order; a new one goes last of yours.
  const place = editing ? mine.indexOf(editing) + 1 : mine.length + 1;
  return (
    <View style={{ position: "absolute", top: 0, left: 0, right: 0, bottom: 0, alignItems: "center", justifyContent: "center" }}>
      <View
        accessibilityRole="dialog"
        accessibilityLabel={editing ? `Edit ${editing.name}` : "New Space"}
        occlude
        focusTrap
        style={{
          width: 356,
          padding: SPACE.lg,
          gap: SPACE.md,
          borderRadius: RADIUS.sheet,
          borderWidth: 1,
          borderColor: theme.popLine,
          backgroundColor: theme.panel,
          shadow: SHADOW.sheet,
        }}
      >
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
        <View style={{ flexDirection: "row", padding: 3, gap: 2, borderRadius: RADIUS.control, backgroundColor: theme.panelHover }}>
          {(["Details", "Colours"] as const).map((label) => {
            const on = label === page;
            return (
              <View
                key={label}
                accessibilityRole="radio"
                accessibilityLabel={label}
                accessibilityState={{ checked: on }}
                onPress={() => setPage(label)}
                style={{
                  flex: 1, height: 28, borderRadius: RADIUS.chip, alignItems: "center", justifyContent: "center",
                  backgroundColor: on ? (dark ? theme.active : "#FFFFFF") : undefined,
                  shadow: on ? SHADOW.lift : undefined,
                }}
              >
                <Text style={{ fontSize: TYPE.row, fontWeight: on ? "semibold" : "normal", color: on ? theme.ink : theme.mute }}>{label}</Text>
              </View>
            );
          })}
        </View>
        <ScrollView key={page} style={{ height: Math.max(120, Math.min(318, height - 240)) }}>
          {page === "Colours" ? (
            <SpaceColours draft={draft} change={change} defaults={{ accent: state.prefs.accent, glass: state.glass }} />
          ) : (
            <View style={{ gap: SPACE.md }}>
              <IconGrid icon={icon} ink={ink} previewInk={previewInk} onPick={(icon) => change({ icon })} />
              <Text style={{ fontSize: TYPE.caption, fontWeight: "semibold", color: theme.mute }}>Clean up tabs left unseen for</Text>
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
            </View>
          )}
        </ScrollView>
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
