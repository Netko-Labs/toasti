/**
 * The "Sidebar colour" panel's Colours page: one to three colours, each from Toasti's ten, the area
 * and the hue strip or its HEX, and the grain and direction they are painted with. A theme opened
 * here is taken as its colours, and any change makes them the person's own.
 */
import { View } from "@mirinjs/metal";
import { useEffect, useState } from "react";
import { type GlassSettings, isShifted, pickedPaint, repaint, stopTints, tintChoices } from "../glass.ts";
import { neighbour } from "../gradient.ts";
import { type Hsv, hsvToRgb, parseHex, rgbToHsv, toHex } from "../state/pickers.ts";
import { ColourDot } from "./ColourDot.tsx";
import { ColourArea, type DragPhase, Field, HueStrip, PICKER_SKY, stepArea } from "./ColourPicker.tsx";
import { ColourStops } from "./ColourStops.tsx";
import { useFieldKeys } from "./field-keys.ts";
import { SliderRow } from "./GlassControls.tsx";
import type { Nudges } from "./nudges.ts";

const AREA_HEIGHT = 112;
/** What a key step moves: grain in percent, direction in degrees. */
const GRAIN_STEP = 5;
const ANGLE_STEP = 15;

/** Sky's hue: what the area shows for a grey or a near-white (Flour's own hue would paint it yellow). */
const GREY_HUE = rgbToHsv(PICKER_SKY).h;

const hsvOf = (hex: string, keep?: Hsv): Hsv => {
  const to = rgbToHsv(parseHex(hex) ?? PICKER_SKY);
  // A grey, or nearly one, has no hue to show: keep the one the strip shows, else Sky's.
  return to.s < 0.08 ? { ...to, h: keep?.h ?? GREY_HUE } : to;
};

const hexOf = (hsv: Hsv): string => toHex(hsvToRgb(hsv)).toUpperCase();

export function ColoursPage({ glass, dark, width, roles, nudges, onChange }: {
  glass: GlassSettings;
  dark: boolean;
  width: number;
  roles: boolean;
  nudges: Nudges;
  onChange: (change: Partial<GlassSettings>, phase: DragPhase) => void;
}): React.ReactElement {
  const paint = pickedPaint(glass, dark);
  const tints = stopTints(glass, dark);
  const [stop, setStop] = useState(0);
  const at = Math.min(stop, tints.length - 1);
  const tint = tints[at] ?? glass.tint;
  const hex = paint.stops[at] ?? "#000000";
  const { hsv, typed, setHsv, setTyped } = usePicked(hex);
  const fieldKeys = useFieldKeys();

  const paintStop = (next: string, phase: DragPhase = "end"): void => onChange(repaint(glass, tints.map((was, index) => (index === at ? next : was))), phase);
  const pickHsv = (next: Hsv, phase: DragPhase): void => {
    setTyped(null);
    setHsv(next);
    paintStop(hexOf(next), phase);
  };
  const setGrain = (grain: number, phase: DragPhase): void => onChange({ grain: Math.round(Math.min(100, Math.max(0, grain))) }, phase);
  const setAngle = (angle: number, phase: DragPhase): void => onChange({ angle: Math.round(Math.min(359, Math.max(0, angle))) }, phase);
  const dots = tintChoices(dark);
  return (
    <>
      <ColourStops
        stops={paint.stops}
        picked={at}
        isMoved={isShifted(paint, dark)}
        onPick={(index) => { setTyped(null); setStop(index); }}
        onAdd={() => { setTyped(null); setStop(tints.length); onChange(repaint(glass, [...tints, neighbour(paint.stops.at(-1) ?? hex)]), "end"); }}
        onRemove={() => { setTyped(null); setStop(Math.max(0, at - 1)); onChange(repaint(glass, tints.filter((_, index) => index !== at)), "end"); }}
      />
      {/* Two rows of five, each dot's ring inside the padding (a scrolling panel would clip it outside). */}
      <View accessibilityRole={roles ? "radiogroup" : undefined} accessibilityLabel="Colours" focusGroup style={{ gap: 4 }}>
        {[dots.slice(0, 5), dots.slice(5)].map((row) => (
          <View key={row[0]?.id} style={{ flexDirection: "row", justifyContent: "space-between" }}>
            {row.map((dot) => (
              <ColourDot
                key={dot.id}
                name={dot.name}
                hex={dot.hex}
                on={dot.id === tint || dot.hex === tint.toUpperCase()}
                radio={roles}
                onPress={() => { setTyped(null); paintStop(dot.id); }}
              />
            ))}
          </View>
        ))}
      </View>
      <ColourArea
        hsv={hsv}
        width={width}
        height={AREA_HEIGHT}
        thumb={18}
        focusable
        onFocus={nudges.on("area", (by, vertical) => pickHsv(stepArea(hsv, vertical ? "v" : "s", by), "end"))}
        onChange={pickHsv}
      />
      <HueStrip hsv={hsv} width={width} focusable onFocus={nudges.on("hue", (by) => pickHsv(stepArea(hsv, "h", by), "end"))} onChange={pickHsv} />
      <View style={{ flexDirection: "row" }}>
        <Field
          label="HEX"
          value={typed ?? hex.toUpperCase()}
          onChange={(text) => {
            setTyped(text);
            const parsed = parseHex(text);
            if (parsed) paintStop(toHex(parsed).toUpperCase());
          }}
          onSubmit={() => setTyped(null)}
          onKeyPress={fieldKeys}
        />
      </View>
      <SliderRow label="Grain" value={paint.grain} min={0} max={100} roles={roles} onFocus={nudges.on("grain", (by) => setGrain(paint.grain + by * GRAIN_STEP, "end"))} onChange={setGrain} />
      {paint.stops.length > 1 ? (
        <SliderRow label="Direction" value={paint.angle} min={0} max={359} unit="°" step={ANGLE_STEP} roles={roles} onFocus={nudges.on("angle", (by) => setAngle(paint.angle + by * ANGLE_STEP, "end"))} onChange={setAngle} />
      ) : null}
    </>
  );
}

/** What the area and the strip show, and the HEX while it is typed. */
function usePicked(hex: string): { hsv: Hsv; typed: string | null; setHsv: (hsv: Hsv) => void; setTyped: (text: string | null) => void } {
  const [hsv, setHsv] = useState<Hsv>(() => hsvOf(hex));
  const [typed, setTyped] = useState<string | null>(null);
  // A colour picked elsewhere (a dot, another stop, Reset, the HEX field) moves the area and the strip.
  useEffect(() => {
    setHsv((was) => (hexOf(was) === hex.toUpperCase() ? was : hsvOf(hex, was)));
  }, [hex]);
  return { hsv, typed, setHsv, setTyped };
}
