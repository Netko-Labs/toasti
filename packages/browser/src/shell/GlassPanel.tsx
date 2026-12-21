/**
 * "Sidebar colour": the panel that colours the sidebar's glass (the
 * colour-panel mockup, `tasks/hifi/colour-panel.mjs`). Opened from the
 * Space's menu, the command bar's "Sidebar colour" and Settings ›
 * Appearance; Escape or a press outside closes it. Rows: the title and
 * Reset; Match light and dark and Toasti's ten colours; the
 * area and the hue strip for any colour, shared with a page's colour field
 * (`ColourPicker.tsx`), its typed HEX, then the material and only while
 * it is on, Opacity and Blur. No paragraph.
 *
 * It stands beside the sidebar on whichever side it is, pinned, peeking or
 * hidden, and inside a small window (`panelPlace`). It is drawn solid in
 * the theme's own panel colour, so its words read whatever the glass is.
 *
 * Dragging the area, the strip or the opacity shows the colour at once
 * through `onPreview` (the shell draws the glass from it) and keeps the
 * settings only when the button lifts; the arrows walk whichever has the
 * keyboard. The opacity starts at the colour's floor (`opacityRange`): the
 * lowest at which its words keep their contrast on any backdrop.
 */
import { ScrollView, Text, useHostProtocol, View, type WindowKeyInfo } from "@mirinjs/metal";
import { useEffect, useRef, useState } from "react";
import {
  BLURS,
  frostOpacity,
  type GlassSettings,
  opacityRange,
  tintChoices,
  tintHex,
} from "../glass.ts";
import { type Hsv, hsvToRgb, parseHex, rgbToHsv, toHex } from "../state/pickers.ts";
import type { Action } from "../state/types.ts";
import { inkOnFill } from "../colour.ts";
import { RADIUS, SHADOW, SPACE, SWITCH_OFF, useTheme } from "../theme.ts";
import { AutoTintDot, ColourDot } from "./ColourDot.tsx";
import { ColourArea, type DragPhase, Field, HueStrip, PICKER_SKY, stepArea } from "./ColourPicker.tsx";
import { useFieldKeys } from "./field-keys.ts";
import { supportsLiquidGlass } from "../platform.ts";
import { FLOAT_INSET, pinnedSidebarWidth, SIDEBAR_WIDTH } from "./Sidebar.tsx";
import { GUTTER } from "./slide.ts";

type Dispatch = (action: Action) => void;

export const PANEL_WIDTH = 276;
const PAD = 16;
const AREA_HEIGHT = 128;
/** Between the panel and the sidebar, or the window's edge. */
const GAP = 12;
/** What the panel keeps clear of the window's edges. */
const MARGIN = 8;
const MAC_TOP = 44;
/** About the panel's height with Opacity and Blur showing. */
export const PANEL_HEIGHT = 482;
/** What an opacity key step moves, percent. */
const STEP = 5;

/** Where the panel stands: from which edge of the window, how far, how wide, and whether it must scroll. */
export interface PanelPlace {
  edge: "left" | "right";
  offset: number;
  width: number;
  /** The window is shorter than the panel: it fills the height and scrolls. */
  tight: boolean;
  /** Keep the native window controls clear. AppKit controls the blur. */
  mac?: boolean;
}

/**
 * Beside the sidebar, on its side: past a pinned one, past a peeking one
 * and its inset, or by the window's edge when it is hidden. A window too
 * narrow for that keeps the panel inside it (over the sidebar), and one
 * narrower than the panel narrows it.
 */
export function panelPlace(o: {
  side: "left" | "right";
  sidebar: "pinned" | "floating" | "hidden";
  windowWidth: number;
  windowHeight: number;
  mac?: boolean;
  /** How wide the sidebar is drawn, where the person picked its width. */
  sidebarWidth?: number;
}): PanelPlace {
  const pinned = o.sidebarWidth ?? pinnedSidebarWidth(o.windowWidth, o.mac === true);
  const beside = o.sidebar === "pinned" ? pinned : o.sidebar === "floating" ? (o.sidebarWidth ?? SIDEBAR_WIDTH) + 2 * FLOAT_INSET : GUTTER;
  const known = o.windowWidth > 0;
  const width = known ? Math.min(PANEL_WIDTH, Math.max(160, o.windowWidth - 2 * MARGIN)) : PANEL_WIDTH;
  let offset = beside + GAP;
  if (known && offset + width + MARGIN > o.windowWidth) offset = Math.max(MARGIN, o.windowWidth - width - MARGIN);
  const height = PANEL_HEIGHT + 14 + (o.mac ? MAC_TOP : 14);
  return { edge: o.side, offset, width, tight: o.windowHeight > 0 && o.windowHeight < height, ...(o.mac ? { mac: true } : {}) };
}

/** Sky's hue: what the area shows for a grey or a near-white (Flour's own hue would paint it yellow). */
const GREY_HUE = rgbToHsv(PICKER_SKY).h;

const hsvOf = (hex: string, keep?: Hsv): Hsv => {
  const to = rgbToHsv(parseHex(hex) ?? PICKER_SKY);
  // A grey, or nearly one, has no hue to show: keep the one the strip shows, else Sky's.
  return to.s < 0.08 ? { ...to, h: keep?.h ?? GREY_HUE } : to;
};

export function GlassPanel({
  glass,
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
  space?: { id: string; name: string };
  dark: boolean;
  /** The blur isn't confirmed (`sharpBackdrop`): the opacity's floor is higher. */
  sharp: boolean;
  drawing?: boolean;
  place: PanelPlace;
  dispatch: Dispatch;
  /** The glass while something is dragged (the sidebar shows it), null when it lifts. */
  onPreview: (glass: GlassSettings | null) => void;
  /** The keys the panel doesn't use go on to the window's. */
  onWindowKey?: (key: WindowKeyInfo) => void;
}): React.ReactElement {
  const theme = useTheme();
  const fieldKeys = useFieldKeys();
  const roles = useHostProtocol()?.accessRoles === true;
  // While a drag runs, the glass it shows; kept when the button lifts.
  const [draft, setDraft] = useState<GlassSettings | null>(null);
  const shown = draft ?? glass;
  const hex = tintHex(shown.tint, dark);
  const tints = tintChoices(dark);
  const [hsv, setHsv] = useState<Hsv>(() => hsvOf(hex));
  // A colour picked elsewhere (a dot, Reset, Settings, the HEX field) moves the area and the strip.
  useEffect(() => {
    setHsv((was) => (toHex(hsvToRgb(was)).toUpperCase() === hex.toUpperCase() ? was : hsvOf(hex, was)));
  }, [hex]);
  // Closed in the middle of a drag: the glass goes back to what is kept.
  // biome-ignore lint/correctness/useExhaustiveDependencies: only as the panel goes
  useEffect(() => () => onPreview(null), []);
  const [typed, setTyped] = useState<string | null>(null);
  const focused = useRef<"area" | "hue" | "opacity" | null>(null);
  const focus = (what: "area" | "hue" | "opacity") => (on: boolean) => {
    if (on) focused.current = what;
    else if (focused.current === what) focused.current = null;
  };

  const target = space ? { space: space.id } : {};
  const commit = (change: Partial<GlassSettings>): void => dispatch({ type: "setGlass", glass: change, ...target });
  const drag = (change: Partial<GlassSettings>, phase: DragPhase): void => {
    if (phase === "end") {
      setDraft(null);
      onPreview(null);
      commit(change);
      return;
    }
    const next = { ...glass, ...change };
    setDraft(next);
    onPreview(next);
  };
  const pickHsv = (next: Hsv, phase: DragPhase): void => {
    setTyped(null);
    setHsv(next);
    drag({ tint: toHex(hsvToRgb(next)).toUpperCase() }, phase);
  };
  const range = opacityRange(shown, dark, sharp);
  const opacity = frostOpacity(shown, dark, sharp);
  const setOpacity = (value: number, phase: DragPhase): void =>
    drag({ opacity: Math.round(Math.min(range.max, Math.max(range.min, value))) }, phase);

  const keys = (key: WindowKeyInfo): void => {
    const by = key.key === "arrowright" || key.key === "arrowup" ? 1 : key.key === "arrowleft" || key.key === "arrowdown" ? -1 : 0;
    const what = focused.current;
    if (by !== 0 && what !== null) {
      const times = key.shift ? 4 : 1;
      if (what === "opacity") setOpacity(opacity + by * STEP * times, "end");
      else if (what === "hue") pickHsv(stepArea(hsv, "h", by * times), "end");
      else {
        const vertical = key.key === "arrowup" || key.key === "arrowdown";
        pickHsv(stepArea(hsv, vertical ? "v" : "s", by * times), "end");
      }
      return;
    }
    if (key.key === "escape") {
      dispatch({ type: "customize", open: false });
      return;
    }
    onWindowKey?.(key);
  };

  const body = (
    <>
      <View style={{ flexDirection: "row", alignItems: "center" }}>
        <View style={{ flex: 1 }}>
          <Text numberOfLines={1} style={{ fontSize: 15, fontWeight: "semibold", color: theme.ink }}>
            {space ? `${space.name} sidebar` : "Default sidebar"}
          </Text>
        </View>
        <AutoTintDot on={shown.tint === "auto"} onPress={() => { setTyped(null); commit({ tint: "auto" }); }} />
        <View
          accessibilityRole="button"
          accessibilityLabel="Reset sidebar colour"
          focusable
          onPress={() => { setTyped(null); dispatch({ type: "resetGlass", ...target }); }}
          style={{ marginLeft: "auto", paddingVertical: SPACE.xs, paddingHorizontal: SPACE.sm, borderRadius: RADIUS.chip, hoverBackgroundColor: theme.panelHover }}
        >
          <Text style={{ fontSize: 12, fontWeight: "semibold", color: theme.mute }}>{space ? "Use default" : "Reset"}</Text>
        </View>
      </View>
      <View
        accessibilityRole={roles ? "radiogroup" : undefined}
        accessibilityLabel="Colours"
        focusGroup
        // Two rows of five, each dot's ring inside the padding (a scrolling panel would clip it outside).
        style={{ gap: 4 }}
      >
        {[tints.slice(0, 5), tints.slice(5)].map((dots) => (
          <View key={dots[0]?.id} style={{ flexDirection: "row", justifyContent: "space-between" }}>
            {dots.map((tint) => (
              <ColourDot
                key={tint.id}
                name={tint.name}
                hex={tint.hex}
                on={tint.id === shown.tint || tint.hex === shown.tint.toUpperCase()}
                radio={roles}
                onPress={() => {
                  setTyped(null);
                  commit({ tint: tint.id });
                }}
              />
            ))}
          </View>
        ))}
      </View>
      <ColourArea hsv={hsv} width={place.width - 2 * PAD} height={AREA_HEIGHT} thumb={18} focusable onFocus={focus("area")} onChange={pickHsv} />
      <HueStrip hsv={hsv} width={place.width - 2 * PAD} focusable onFocus={focus("hue")} onChange={pickHsv} />
      <View style={{ flexDirection: "row", alignItems: "center", gap: SPACE.sm }}>
        <Field
          label="HEX"
          value={typed ?? hex.toUpperCase()}
          onChange={(text) => {
            setTyped(text);
            const parsed = parseHex(text);
            if (parsed) commit({ tint: toHex(parsed).toUpperCase() });
          }}
          onSubmit={() => setTyped(null)}
          onKeyPress={fieldKeys}
        />
        <View style={{ width: 16, height: 16, flexShrink: 0, borderRadius: 8, backgroundColor: hex, borderWidth: 1, borderColor: theme.line }} />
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
            <Opacity value={opacity} min={range.min} max={range.max} roles={roles} onFocus={focus("opacity")} onChange={setOpacity} />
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
          gap: 14,
          borderRadius: 20,
          borderWidth: 1,
          borderColor: theme.popLine,
          backgroundColor: theme.panel,
          shadow: SHADOW.sheet,
        }}
      >
        {place.tight ? (
          <ScrollView style={{ flex: 1 }}>
            <View style={{ gap: 14 }}>{body}</View>
          </ScrollView>
        ) : (
          body
        )}
      </View>
    </View>
  );
}

const MAC_MATERIALS = [["liquid", "Liquid Glass"], ["frosted", "Frosted"], ["solid", "Solid"]] as const;

function MacMaterial({ glass, commit }: {
  glass: GlassSettings;
  commit: (change: Partial<GlassSettings>) => void;
}): React.ReactElement {
  const theme = useTheme();
  const selected = glass.on ? glass.macStyle ?? "liquid" : "solid";
  return (
    <View
      accessibilityRole="radiogroup"
      accessibilityLabel="Sidebar material"
      style={{ flexDirection: "row", padding: 3, borderRadius: RADIUS.control, backgroundColor: theme.panelHover }}
    >
      {MAC_MATERIALS.map(([id, name]) => {
        const on = selected === id;
        return (
          <View
            key={id}
            accessibilityRole="radio"
            accessibilityLabel={name}
            accessibilityState={{ checked: on }}
            focusable
            onPress={() => commit(id === "solid" ? { on: false } : { on: true, macStyle: id })}
            style={{
              flex: id === "liquid" ? 1.5 : 1, height: 28, alignItems: "center", justifyContent: "center",
              borderRadius: RADIUS.control - 2, backgroundColor: on ? theme.active : undefined,
              shadow: on && !theme.dark ? "0 1 2 0 #0000001F" : undefined,
            }}
          >
            <Text style={{ fontSize: 12, fontWeight: on ? "semibold" : "medium", color: on ? theme.ink : theme.mute }}>{name}</Text>
          </View>
        );
      })}
    </View>
  );
}

function Switch({ on, label, onChange }: { on: boolean; label: string; onChange: (on: boolean) => void }): React.ReactElement {
  const theme = useTheme();
  return (
    <View
      accessibilityRole="switch"
      accessibilityLabel={label}
      accessibilityState={{ checked: on }}
      focusable
      onPress={() => onChange(!on)}
      style={{
        marginLeft: "auto",
        width: 36,
        height: 22,
        borderRadius: RADIUS.pill,
        backgroundColor: on ? theme.accentControl : SWITCH_OFF,
        justifyContent: "center",
        paddingLeft: on ? 17 : 3,
      }}
    >
      <View style={{ width: 16, height: 16, flexShrink: 0, borderRadius: 8, backgroundColor: on ? inkOnFill(theme.accentControl) : "#FFFFFF", shadow: "0 1 2 0 #00000040" }} />
    </View>
  );
}

function Opacity({
  value,
  min,
  max,
  roles,
  onFocus,
  onChange,
}: {
  value: number;
  min: number;
  max: number;
  roles: boolean;
  onFocus: (focused: boolean) => void;
  onChange: (value: number, phase: DragPhase) => void;
}): React.ReactElement {
  const theme = useTheme();
  const fraction = max > min ? (value - min) / (max - min) : 1;
  const percent = `${Math.round(fraction * 100)}%` as const;
  return (
    <View style={{ flexDirection: "row", alignItems: "center", gap: 12 }}>
      <View style={{ width: 52 }}>
        <Text style={{ fontSize: 13, fontWeight: "medium", color: theme.ink }}>Opacity</Text>
      </View>
      <View
        accessibilityRole={roles ? "slider" : undefined}
        accessibilityLabel="Opacity"
        accessibilityValue={roles ? { min, max, now: value, text: `${value}%` } : undefined}
        focusable
        onFocusChange={(event) => onFocus(event.focused)}
        onAccessibilityAction={(event) => onChange(value + (event.action === "increment" ? STEP : -STEP), "end")}
        onPointer={(event) => {
          if (!event.bounds || event.bounds.width <= 0 || event.phase === "hover") return;
          const at = Math.min(1, Math.max(0, (event.x - event.bounds.x) / event.bounds.width));
          onChange(min + at * (max - min), event.phase === "up" ? "end" : "move");
        }}
        style={{ flex: 1, height: 20, justifyContent: "center" }}
      >
        <View style={{ height: 6, borderRadius: 3, backgroundColor: theme.panelHover }}>
          <View style={{ width: percent, height: 6, borderRadius: 3, backgroundColor: theme.accentControl }} />
        </View>
        <View style={{ position: "absolute", left: 0, right: 0, flexDirection: "row", alignItems: "center" }}>
          <View style={{ width: percent }} />
          <View
            style={{
              marginLeft: -8,
              width: 16,
              height: 16,
              flexShrink: 0,
              borderRadius: 8,
              borderWidth: 2.5,
              borderColor: "#FFFFFF",
              backgroundColor: "#FFFFFF",
              shadow: "0 1 4 0 #00000080",
            }}
          />
        </View>
      </View>
      <Text style={{ fontSize: 12, fontWeight: "medium", color: theme.mute }}>{`${value}%`}</Text>
    </View>
  );
}

function Blur({ value, onChange }: { value: GlassSettings["blur"]; onChange: (blur: GlassSettings["blur"]) => void }): React.ReactElement {
  const theme = useTheme();
  return (
    <View style={{ flexDirection: "row", alignItems: "center" }}>
      <Text style={{ fontSize: 13, fontWeight: "medium", color: theme.ink }}>Blur</Text>
      <View
        accessibilityRole="tablist"
        accessibilityLabel="Blur"
        focusGroup
        style={{ marginLeft: "auto", flexDirection: "row", gap: 2, padding: 3, borderRadius: RADIUS.pill, backgroundColor: theme.panelHover }}
      >
        {BLURS.map((blur) => {
          const on = blur.id === value;
          return (
            <View
              key={blur.id}
              accessibilityRole="tab"
              accessibilityLabel={`Blur: ${blur.name}`}
              accessibilityState={{ selected: on }}
              focusable
              onPress={() => onChange(blur.id)}
              style={{
                height: 26,
                paddingHorizontal: 13,
                borderRadius: RADIUS.pill,
                justifyContent: "center",
                backgroundColor: on ? (theme.dark ? theme.active : "#FFFFFF") : undefined,
                shadow: on && !theme.dark ? "0 1 2 0 #0000001F" : undefined,
              }}
            >
              <Text style={{ fontSize: 13, fontWeight: on ? "semibold" : "medium", color: on ? theme.ink : theme.mute }}>{blur.name}</Text>
            </View>
          );
        })}
      </View>
    </View>
  );
}
