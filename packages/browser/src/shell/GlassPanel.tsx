/**
 * "Sidebar colour": the panel that colours the sidebar's glass (the
 * colour-panel mockup, `tasks/hifi/colour-panel.mjs`). Opened from the
 * Space's menu, the command bar's "Sidebar colour" and Settings ›
 * Appearance; Escape or a press outside closes it. Its Themes page sets the
 * sidebar and the accent together (`ThemePicker.tsx`); its Colours page
 * mixes the person's own (`ColoursPage.tsx`). Under both: the material and,
 * only while it is on, Opacity and Blur. No paragraph.
 *
 * It stands beside the sidebar on whichever side it is, pinned, peeking or
 * hidden, and inside a small window (`panel-place.ts`). It is drawn solid in
 * the theme's own panel colour, so its words read whatever the glass is.
 *
 * Dragging a colour or a slider shows it at once through `onPreview` (the
 * shell draws the glass from it) and keeps the settings only when the button
 * lifts; the arrows walk whichever has the keyboard. The opacity starts at
 * the colour's floor (`opacityRange`): the lowest at which its words keep
 * their contrast on any backdrop.
 */
import { ScrollView, Text, useHostProtocol, View, type WindowKeyInfo } from "@mirinjs/metal";
import { useEffect, useState } from "react";
import { frostOpacity, type GlassSettings, opacityRange } from "../glass.ts";
import { supportsLiquidGlass } from "../platform.ts";
import { isAutomatic, wornTheme } from "../state/space-appearance.ts";
import type { Action } from "../state/types.ts";
import { RADIUS, SHADOW, SPACE, useTheme } from "../theme.ts";
import { themeOf } from "../themes.ts";
import { AutoTintDot } from "./ColourDot.tsx";
import type { DragPhase } from "./ColourPicker.tsx";
import { ColoursPage } from "./ColoursPage.tsx";
import { Blur, MacMaterial, SliderRow, Switch } from "./GlassControls.tsx";
import { useNudges } from "./nudges.ts";
import { MAC_TOP, MARGIN, type PanelPlace } from "./panel-place.ts";
import { Segments } from "./Segments.tsx";
import { pickerHeight, ThemePicker } from "./ThemePicker.tsx";

const PAD = 16;
const GAP = 14;
const PAGES = ["Themes", "Colours"] as const;
const COLUMNS = 3;
const TILE = 64;
/** Both pages take the taller one's height, so the pages' own buttons stay under the pointer. */
const PAGE_HEIGHT = pickerHeight(COLUMNS, TILE);
const OPACITY_STEP = 5;

/** The glass while something is dragged (the sidebar shows it), and what keeps it. */
function useDraft(glass: GlassSettings, commit: (change: Partial<GlassSettings>) => void, onPreview: (glass: GlassSettings | null) => void) {
  const [draft, setDraft] = useState<GlassSettings | null>(null);
  // Closed in the middle of a drag: the glass goes back to what is kept.
  // biome-ignore lint/correctness/useExhaustiveDependencies: only as the panel goes
  useEffect(() => () => onPreview(null), []);
  const change = (part: Partial<GlassSettings>, phase: DragPhase): void => {
    const next = phase === "end" ? null : { ...glass, ...part };
    setDraft(next);
    onPreview(next);
    if (phase === "end") commit(part);
  };
  return { shown: draft ?? glass, change };
}

export function GlassPanel({
  glass,
  accent,
  space,
  dark,
  sharp,
  drawing = true,
  place,
  dispatch,
  onPreview,
  onWindowKey,
}: {
  glass: GlassSettings;
  accent: string;
  space?: { id: string; name: string };
  dark: boolean;
  /** The blur isn't confirmed (`sharpBackdrop`): the opacity's floor is higher. */
  sharp: boolean;
  drawing?: boolean;
  place: PanelPlace;
  dispatch: (action: Action) => void;
  /** The glass while something is dragged (the sidebar shows it), null when it lifts. */
  onPreview: (glass: GlassSettings | null) => void;
  /** The keys the panel doesn't use go on to the window's. */
  onWindowKey?: (key: WindowKeyInfo) => void;
}): React.ReactElement {
  const theme = useTheme();
  const roles = useHostProtocol()?.accessRoles === true;
  const nudges = useNudges();
  const target = space ? { space: space.id } : {};
  const commit = (change: Partial<GlassSettings>): void => dispatch({ type: "setGlass", glass: change, ...target });
  const { shown, change } = useDraft(glass, commit, onPreview);
  const [page, setPage] = useState<(typeof PAGES)[number]>(themeOf(glass.tint) || isAutomatic(glass) ? "Themes" : "Colours");
  const width = place.width - 2 * PAD;
  const range = opacityRange(shown, dark, sharp);
  const opacity = frostOpacity(shown, dark, sharp);
  const setOpacity = (value: number, phase: DragPhase): void =>
    change({ opacity: Math.round(Math.min(range.max, Math.max(range.min, value))) }, phase);
  const keys = (key: WindowKeyInfo): void => {
    if (nudges.take(key)) return;
    if (key.key === "escape") dispatch({ type: "customize", open: false });
    else onWindowKey?.(key);
  };

  const body = (
    <>
      <View style={{ flexDirection: "row", alignItems: "center" }}>
        <View style={{ flex: 1 }}>
          <Text numberOfLines={1} style={{ fontSize: 15, fontWeight: "semibold", color: theme.ink }}>
            {space ? `${space.name} sidebar` : "Default sidebar"}
          </Text>
        </View>
        <AutoTintDot on={isAutomatic(shown)} onPress={() => commit(wornTheme(glass, "auto").glass)} />
        <View
          accessibilityRole="button"
          accessibilityLabel="Reset sidebar colour"
          focusable
          onPress={() => dispatch({ type: "resetGlass", ...target })}
          style={{ marginLeft: "auto", paddingVertical: SPACE.xs, paddingHorizontal: SPACE.sm, borderRadius: RADIUS.chip, hoverBackgroundColor: theme.panelHover }}
        >
          <Text style={{ fontSize: 12, fontWeight: "semibold", color: theme.mute }}>{space ? "Use default" : "Reset"}</Text>
        </View>
      </View>
      <Segments label="Sidebar colour pages" pages={PAGES} page={page} onPick={setPage} />
      <View style={{ minHeight: PAGE_HEIGHT, gap: GAP }}>
        {page === "Themes" ? (
          <ThemePicker
            glass={shown}
            accent={accent}
            dark={dark}
            width={width}
            columns={COLUMNS}
            preview={TILE}
            onPick={(id) => dispatch({ type: "wearTheme", theme: id, ...target })}
            onCustom={() => setPage("Colours")}
          />
        ) : (
          <ColoursPage glass={shown} dark={dark} width={width} roles={roles} nudges={nudges} onChange={change} />
        )}
      </View>
      <View style={{ height: 1, backgroundColor: theme.line }} />
      {place.mac && supportsLiquidGlass ? (
        <MacMaterial glass={shown} commit={commit} />
      ) : (
        <View style={{ flexDirection: "row", alignItems: "center" }}>
          <Text style={{ fontSize: 13, fontWeight: "medium", color: theme.ink }}>Frosted glass</Text>
          <Switch on={shown.on} label="Frosted glass" onChange={(on) => commit({ on })} />
        </View>
      )}
      {shown.on ? (
        <>
          {place.mac && !drawing ? (
            <Text style={{ fontSize: 12, color: theme.mute }}>Glass is unavailable. Check Reduce Transparency in macOS Accessibility settings.</Text>
          ) : (
            <SliderRow
              label="Opacity"
              value={opacity}
              min={range.min}
              max={range.max}
              step={OPACITY_STEP}
              roles={roles}
              onFocus={nudges.on("opacity", (by) => setOpacity(opacity + by * OPACITY_STEP, "end"))}
              onChange={setOpacity}
            />
          )}
          {place.mac ? null : <Blur value={shown.blur} onChange={(blur) => commit({ blur })} />}
        </>
      ) : null}
    </>
  );

  return (
    <View occlude style={{ position: "absolute", top: 0, left: 0, right: 0, bottom: 0 }} onWindowKeyDown={keys}>
      <View
        accessibilityLabel="Close sidebar colour"
        onPress={() => dispatch({ type: "customize", open: false })}
        style={{ position: "absolute", top: 0, left: 0, right: 0, bottom: 0 }}
      />
      <View
        accessibilityRole="dialog"
        accessibilityLabel="Sidebar colour"
        occlude
        focusTrap
        style={{
          position: "absolute",
          [place.edge]: place.offset,
          ...(place.tight ? { top: place.mac ? MAC_TOP : MARGIN, bottom: MARGIN } : { bottom: 14 }),
          width: place.width,
          padding: PAD,
          gap: GAP,
          borderRadius: 20,
          borderWidth: 1,
          borderColor: theme.popLine,
          backgroundColor: theme.panel,
          shadow: SHADOW.sheet,
        }}
      >
        {place.tight ? (
          <ScrollView style={{ flex: 1 }}>
            <View style={{ gap: GAP }}>{body}</View>
          </ScrollView>
        ) : (
          body
        )}
      </View>
    </View>
  );
}
