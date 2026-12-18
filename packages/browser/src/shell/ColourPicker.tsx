/**
 * The colour picker (the Pickers board): the area (saturation across, value
 * down) and the hue strip, both dragged; the colour as HEX or RGB, typed;
 * nine of Toasti's colours as swatches; Done. No eyedropper: the host can't
 * read a pixel off the screen yet. Return answers, Escape leaves the field as
 * it was. The gradients are SVG files `<Image>` draws (`colour-images.ts`).
 */
import { Image, Text, TextInput, View } from "@mirinjs/metal";
import { useRef, useState } from "react";
import type { Answer, PickerRequest } from "../bridge/protocol.ts";
import { PALETTE } from "../palette.ts";
import { type Hsv, hsvToRgb, parseHex, type Rgb, rgbToHsv, toHex } from "../state/pickers.ts";
import { RADIUS, SPACE, TYPE, useTheme } from "../theme.ts";
import { areaImage, hueImage } from "./colour-images.ts";
import { useFieldKeys } from "./field-keys.ts";
import { PickerCard, PickerFoot } from "./Pickers.tsx";

const WIDTH = 276;
/** The card's inside width. */
const INNER = WIDTH - 28;
const AREA_HEIGHT = 136;
const HUE_HEIGHT = 12;
/** The swatches: nine of Toasti's colours, as the board shows them. */
const SWATCHES = ["sky", "peppermint", "avocado", "basil", "marmalade", "jam", "fig", "crust", "pepper"];

type Bounds = { x: number; y: number; width: number; height: number };

const clamp01 = (n: number): number => Math.min(1, Math.max(0, n));

export function ColourPicker({ request, answer }: { request: PickerRequest; answer: (answer: Answer) => void }): React.ReactElement {
  const theme = useTheme();
  const fieldKeys = useFieldKeys();
  const [hsv, setHsv] = useState<Hsv>(() => rgbToHsv(parseHex(request.value) ?? { r: 0x25, g: 0x66, b: 0xad }));
  const [mode, setMode] = useState<"HEX" | "RGB">("HEX");
  // What is typed, while it is typed; the colour follows once it reads as one.
  const [typed, setTyped] = useState<string | null>(null);
  const rgb = hsvToRgb(hsv);
  const hex = toHex(rgb);
  const done = (): void => answer({ id: request.id, value: hex });
  const setRgb = (next: Rgb): void => setHsv((was) => {
    const to = rgbToHsv(next);
    // A grey has no hue: keep the one the strip shows.
    return to.s === 0 ? { ...to, h: was.h } : to;
  });
  const swatches = SWATCHES.flatMap((id) => {
    const color = PALETTE.find((c) => c.id === id);
    return color ? [theme.dark ? color.dark : color.light] : [];
  });
  return (
    <PickerCard
      label="Choose a colour"
      width={WIDTH}
      onKey={({ key }) => {
        if (key === "escape") answer({ id: request.id });
        else if (key === "enter") done();
      }}
    >
      <ColourArea
        hsv={hsv}
        width={INNER}
        height={AREA_HEIGHT}
        onChange={(next) => {
          setTyped(null);
          setHsv(next);
        }}
      />
      <HueStrip
        hsv={hsv}
        width={INNER}
        onChange={(next) => {
          setTyped(null);
          setHsv(next);
        }}
      />
      <View style={{ flexDirection: "row", alignItems: "center", gap: SPACE.sm }}>
        {mode === "HEX" ? (
          <Field
            label="HEX"
            value={typed ?? hex.toUpperCase()}
            onChange={(text) => {
              setTyped(text);
              const parsed = parseHex(text);
              if (parsed) setRgb(parsed);
            }}
            onSubmit={done}
            onKeyPress={fieldKeys}
          />
        ) : (
          (["r", "g", "b"] as const).map((channel) => (
            <Field
              key={channel}
              label={channel.toUpperCase()}
              value={String(rgb[channel])}
              narrow
              onChange={(text) => {
                const n = Number.parseInt(text, 10);
                if (Number.isInteger(n) && n >= 0 && n <= 255) setRgb({ ...rgb, [channel]: n });
              }}
              onSubmit={done}
              onKeyPress={fieldKeys}
            />
          ))
        )}
        <Segmented options={["HEX", "RGB"]} selected={mode} pick={(m) => {
          setTyped(null);
          setMode(m);
        }} />
      </View>
      <View style={{ height: 1, backgroundColor: theme.line }} />
      <View style={{ flexDirection: "row", justifyContent: "space-between" }}>
        {swatches.map((color, i) => {
          const on = color.toLowerCase() === hex;
          return (
            // The picked one is ringed in the accent, a gap of the card between.
            <View
              key={color}
              accessibilityRole="button"
              accessibilityLabel={`${PALETTE.find((c) => c.id === SWATCHES[i])?.name ?? "Colour"} ${color}`}
              accessibilityState={{ selected: on }}
              onPress={() => {
                setTyped(null);
                setRgb(parseHex(color) ?? rgb);
              }}
              style={{
                width: 26,
                height: 26,
                flexShrink: 0,
                borderRadius: RADIUS.pill,
                alignItems: "center",
                justifyContent: "center",
                borderWidth: 2,
                borderColor: on ? theme.accentInk : "#00000000",
              }}
            >
              <View style={{ width: 18, height: 18, flexShrink: 0, borderRadius: RADIUS.pill, backgroundColor: color }} />
            </View>
          );
        })}
      </View>
      <PickerFoot clear="Cancel" onClear={() => answer({ id: request.id })} onDone={done} />
    </PickerCard>
  );
}

/** A pointer phase, as the area and the strip report it: `end` when the button lifts. */
export type DragPhase = "move" | "end";

/**
 * The area: saturation across, brightness down, dragged; a slider to a
 * screen reader. `focusable` and `onFocus` let a panel walk it with the
 * arrows (`stepArea`).
 */
export function ColourArea({
  hsv,
  width,
  height,
  radius = RADIUS.frame,
  thumb = 16,
  onChange,
  focusable = false,
  onFocus,
}: {
  hsv: Hsv;
  width: number;
  height: number;
  radius?: number;
  /** The thumb's size: 16 in the page's picker, 18 in the sidebar's panel. */
  thumb?: number;
  onChange: (hsv: Hsv, phase: DragPhase) => void;
  focusable?: boolean;
  onFocus?: (focused: boolean) => void;
}): React.ReactElement {
  const area = useRef<Bounds | null>(null);
  return (
    <View
      accessibilityRole="slider"
      accessibilityLabel={`Saturation ${Math.round(hsv.s * 100)} %, brightness ${Math.round(hsv.v * 100)} %`}
      focusable={focusable || undefined}
      onFocusChange={onFocus ? (event) => onFocus(event.focused) : undefined}
      onAccessibilityAction={(event) => onChange(stepArea(hsv, "v", event.action === "increment" ? 1 : -1), "end")}
      onLayout={(bounds) => {
        area.current = bounds;
      }}
      onPointer={(event) => {
        const at = event.bounds ?? area.current;
        if (!at || event.phase === "hover") return;
        const next = { h: hsv.h, s: clamp01((event.x - at.x) / at.width), v: 1 - clamp01((event.y - at.y) / at.height) };
        onChange(next, event.phase === "up" ? "end" : "move");
      }}
      style={{ width, height, borderRadius: radius, overflow: "hidden", flexShrink: 0 }}
    >
      <Gradient source={areaImage(hsv.h, width, height)} width={width} height={height} radius={radius} />
      <Thumb left={hsv.s * width} top={(1 - hsv.v) * height} size={thumb} color={toHex(hsvToRgb(hsv))} />
    </View>
  );
}

/** The hue strip, dragged; a slider to a screen reader. */
export function HueStrip({
  hsv,
  width,
  onChange,
  focusable = false,
  onFocus,
}: {
  hsv: Hsv;
  width: number;
  onChange: (hsv: Hsv, phase: DragPhase) => void;
  focusable?: boolean;
  onFocus?: (focused: boolean) => void;
}): React.ReactElement {
  const strip = useRef<Bounds | null>(null);
  return (
    <View
      accessibilityRole="slider"
      accessibilityLabel={`Hue ${Math.round(hsv.h)}°`}
      focusable={focusable || undefined}
      onFocusChange={onFocus ? (event) => onFocus(event.focused) : undefined}
      onAccessibilityAction={(event) => onChange(stepArea(hsv, "h", event.action === "increment" ? 1 : -1), "end")}
      onLayout={(bounds) => {
        strip.current = bounds;
      }}
      onPointer={(event) => {
        const at = event.bounds ?? strip.current;
        if (!at || event.phase === "hover") return;
        onChange({ ...hsv, h: Math.min(359, clamp01((event.x - at.x) / at.width) * 360) }, event.phase === "up" ? "end" : "move");
      }}
      style={{ width, height: 18, justifyContent: "center", flexShrink: 0 }}
    >
      <Gradient source={hueImage(width, HUE_HEIGHT)} width={width} height={HUE_HEIGHT} radius={HUE_HEIGHT / 2} top={(18 - HUE_HEIGHT) / 2} />
      <Thumb left={(hsv.h / 360) * width} top={9} size={18} color={toHex(hsvToRgb({ h: hsv.h, s: 1, v: 1 }))} />
    </View>
  );
}

/** One keyboard step of the area or the strip: hue by 5°, saturation and brightness by 5 %. */
export function stepArea(hsv: Hsv, what: "h" | "s" | "v", by: number): Hsv {
  if (what === "h") return { ...hsv, h: Math.min(359, Math.max(0, hsv.h + by * 5)) };
  return { ...hsv, [what]: clamp01(hsv[what] + by * 0.05) };
}

function Gradient({
  source,
  width,
  height,
  radius,
  top = 0,
}: {
  source: string | null;
  width: number;
  height: number;
  radius: number;
  top?: number;
}): React.ReactElement | null {
  if (source === null) return null;
  return (
    <View style={{ position: "absolute", left: 0, top, width, height }}>
      <Image source={source} resizeMode="cover" style={{ width, height, borderRadius: radius }} />
    </View>
  );
}

/** A white ring round the colour, centred on its place. */
function Thumb({ left, top, size, color }: { left: number; top: number; size: number; color: string }): React.ReactElement {
  return (
    <View
      style={{
        position: "absolute",
        left: left - size / 2,
        top: top - size / 2,
        width: size,
        height: size,
        borderRadius: size / 2,
        borderWidth: 2.5,
        borderColor: "#FFFFFF",
        backgroundColor: color,
        shadow: "0 1 4 0 #00000080",
      }}
    />
  );
}

export function Field({
  label,
  value,
  narrow = false,
  onChange,
  onSubmit,
  onKeyPress,
}: {
  label: string;
  value: string;
  narrow?: boolean;
  onChange: (text: string) => void;
  onSubmit: () => void;
  onKeyPress: ReturnType<typeof useFieldKeys>;
}): React.ReactElement {
  const theme = useTheme();
  return (
    <View style={{ flex: 1, flexDirection: "row", alignItems: "center", gap: 6, height: 32, paddingLeft: narrow ? 8 : 12, paddingRight: 4, borderRadius: RADIUS.pill, backgroundColor: theme.panelHover }}>
      <Text style={{ fontSize: 11, fontWeight: "semibold", color: theme.mute }}>{label}</Text>
      <TextInput
        value={value}
        onChangeText={onChange}
        onSubmitEditing={onSubmit}
        onKeyPress={onKeyPress}
        accessibilityLabel={label}
        style={{ flex: 1, height: 28, fontSize: TYPE.row, color: theme.ink, backgroundColor: "#00000000", borderColor: "#00000000", focusBorderColor: "#00000000", paddingLeft: 2, paddingRight: 2 }}
      />
    </View>
  );
}

function Segmented<T extends string>({ options, selected, pick }: { options: readonly T[]; selected: T; pick: (option: T) => void }): React.ReactElement {
  const theme = useTheme();
  return (
    <View style={{ flexDirection: "row", gap: 2, padding: 3, borderRadius: RADIUS.pill, backgroundColor: theme.panelHover, flexShrink: 0 }}>
      {options.map((option) => {
        const on = option === selected;
        return (
          <View
            key={option}
            accessibilityRole="button"
            accessibilityLabel={option}
            accessibilityState={{ selected: on }}
            onPress={() => pick(option)}
            style={{ height: 26, paddingHorizontal: 11, borderRadius: RADIUS.pill, justifyContent: "center", backgroundColor: on ? theme.panel : undefined }}
          >
            <Text style={{ fontSize: TYPE.caption, fontWeight: on ? "semibold" : "medium", color: on ? theme.ink : theme.mute }}>{option}</Text>
          </View>
        );
      })}
    </View>
  );
}
