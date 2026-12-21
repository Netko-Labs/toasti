/**
 * The themes as small windows: each tile is the sidebar as that theme would paint it, with its
 * own ink, selected row and accent. Automatic comes first and the person's own colours last.
 */
import { Image, Text, View } from "@mirinjs/metal";
import { floatingLook, type GlassSettings, tintName } from "../glass.ts";
import { isAutomatic, type WornTheme, wornTheme } from "../state/space-appearance.ts";
import { themeFor, useTheme } from "../theme.ts";
import { THEMES, themeOf } from "../themes.ts";
import { gradientImage } from "./colour-images.ts";

const GAP = 10;
/** The selected tile's ring, and the space inside it. */
const RING = 4;
const LABEL = 18;
/** Solid: a tile shows the colours, not what is behind the window. */
const OPAQUE = { available: false, drawing: false };

/** Every row of tiles, their names and the gaps between: what the picker takes of a panel. */
export const pickerHeight = (columns: number, preview: number): number => {
  const rows = Math.ceil((THEMES.length + 2) / columns);
  return rows * (preview + 2 * RING + LABEL) + (rows - 1) * GAP;
};

export function ThemePicker({ glass, accent, dark, width, columns, preview, onPick, onCustom }: {
  glass: GlassSettings;
  accent: string;
  dark: boolean;
  width: number;
  columns: number;
  /** A tile's height, without its name. */
  preview: number;
  /** `auto`, or a theme's id. */
  onPick: (theme: string) => void;
  /** The person's own colours: where they are picked. */
  onCustom: () => void;
}): React.ReactElement {
  const worn = themeOf(glass.tint)?.id;
  const isAuto = isAutomatic(glass);
  const isCustom = worn === undefined && !isAuto;
  const tile = Math.floor((width - (columns - 1) * GAP) / columns);
  const themes = ["auto", ...THEMES.map((theme) => theme.id)].map((id) => ({ id, look: wornTheme(glass, id) }));
  return (
    <View accessibilityRole="radiogroup" accessibilityLabel="Themes" focusGroup style={{ flexDirection: "row", flexWrap: "wrap", gap: GAP }}>
      {themes.map(({ id, look }) => (
        <Tile
          key={id}
          name={id === "auto" ? "Auto" : tintName(id)}
          label={tintName(id)}
          on={id === "auto" ? isAuto : id === worn}
          look={look}
          dark={dark}
          width={tile}
          height={preview}
          onPress={() => onPick(id)}
        />
      ))}
      <Tile name="Your own" label="Your own colours" on={isCustom} look={{ glass, accent }} dark={dark} width={tile} height={preview} onPress={onCustom} />
    </View>
  );
}

function Tile({ name, label, on, look, dark, width, height, onPress }: {
  name: string;
  label: string;
  on: boolean;
  look: WornTheme;
  dark: boolean;
  width: number;
  height: number;
  onPress: () => void;
}): React.ReactElement {
  const theme = useTheme();
  return (
    <View
      accessibilityRole="radio"
      accessibilityLabel={`Theme: ${label}`}
      accessibilityState={{ checked: on }}
      focusable
      onPress={onPress}
      style={{ width, alignItems: "center" }}
    >
      <View style={{ width, height: height + 2 * RING, borderRadius: 14, borderWidth: 2, borderColor: on ? theme.ink : "#00000000", alignItems: "center", justifyContent: "center" }}>
        <MiniWindow look={look} dark={dark} width={width - 2 * RING} height={height} />
      </View>
      <View style={{ height: LABEL, justifyContent: "flex-end" }}>
        <Text numberOfLines={1} style={{ fontSize: 12, fontWeight: on ? "semibold" : "medium", color: on ? theme.ink : theme.mute }}>{name}</Text>
      </View>
    </View>
  );
}

const RADIUS = 10;
const INSET = 4;

/** The sidebar over the left half, a page over the rest: enough to see the words, the selected row and the accent. */
function MiniWindow({ look, dark, width, height }: { look: WornTheme; dark: boolean; width: number; height: number }): React.ReactElement {
  const outer = useTheme();
  const painted = floatingLook(look.glass, dark, OPAQUE);
  const theme = themeFor(dark, painted, false, { accent: look.accent });
  const page = themeFor(dark, undefined, false, { accent: look.accent });
  const sidebar = Math.round(width * 0.56);
  const row = sidebar - 2 * INSET;
  const paint = painted.paint;
  const picture = paint && paint.stops.length > 1
    ? gradientImage({ stops: paint.stops, angle: paint.angle, width, height, box: { x: 0, width: sidebar } }, 1)
    : null;
  const line = (part: number, opacity = 0.8): React.ReactElement => (
    <View style={{ width: Math.round((row - 8) * part), height: 3, borderRadius: 1.5, backgroundColor: theme.ink, opacity }} />
  );
  return (
    <View style={{ width, height, borderRadius: RADIUS, overflow: "hidden", backgroundColor: painted.solid }}>
      {picture ? (
        <View style={{ position: "absolute", left: 0, top: 0, width, height }}>
          <Image source={picture} resizeMode="cover" style={{ width, height, borderRadius: RADIUS }} />
        </View>
      ) : null}
      <View style={{ position: "absolute", left: INSET, top: INSET, width: row, bottom: INSET, gap: 4 }}>
        <View style={{ height: 9, borderRadius: 4.5, backgroundColor: theme.field }} />
        <View style={{ height: 12, borderRadius: 6, backgroundColor: theme.active, flexDirection: "row", alignItems: "center", gap: 3, paddingLeft: 4 }}>
          <View style={{ width: 5, height: 5, flexShrink: 0, borderRadius: 2.5, backgroundColor: theme.accentInk }} />
          <View style={{ width: Math.round((row - 8) * 0.5), height: 3, borderRadius: 1.5, backgroundColor: theme.activeInk }} />
        </View>
        <View style={{ gap: 5, paddingLeft: 4, paddingTop: 2 }}>
          {line(0.8)}
          {line(0.55)}
        </View>
      </View>
      <View style={{ position: "absolute", left: sidebar, top: INSET, right: INSET, bottom: INSET, borderRadius: 7, backgroundColor: page.page, padding: 5, gap: 4 }}>
        <View style={{ width: "70%", height: 3, borderRadius: 1.5, backgroundColor: page.accentControl }} />
        <View style={{ height: 3, borderRadius: 1.5, backgroundColor: page.pageLine }} />
        <View style={{ width: "80%", height: 3, borderRadius: 1.5, backgroundColor: page.pageLine }} />
      </View>
      <View style={{ position: "absolute", left: 0, top: 0, width, height, borderRadius: RADIUS, borderWidth: 1, borderColor: outer.line }} />
    </View>
  );
}
