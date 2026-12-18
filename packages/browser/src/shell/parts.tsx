/** Small pieces the shell repeats. */
import { Image, Svg, Text, View } from "@mirinjs/metal";
import { useState } from "react";
import { faviconFile } from "../favicon-files.ts";
import { BLUEBERRY, spaceInk } from "../palette.ts";
import type { InternalPage } from "../state/internal.ts";
import type { Space } from "../state/types.ts";
import { luminance } from "../glass.ts";
import { HEIGHT, RADIUS, SPACE, TYPE, type Theme, useTheme } from "../theme.ts";
import { Icon, type IconName, type IconWeight } from "./icons.tsx";
import { MARKS, markOf, markSvg } from "./marks.ts";

/** Toasti's own pages wear their own icon, filled in the accent (the NewTab and Settings boards), not a favicon. */
export const PAGE_ICONS: Record<InternalPage, IconName> = {
  newtab: "paw-print",
  settings: "gear-six",
  history: "clock-counter-clockwise",
  downloads: "download-simple",
  about: "info",
  library: "books",
  extensions: "puzzle-piece",
};

/** Whether words on this surface are light (so it is dark): bare marks take their night twins. */
function onDark(ink: string): boolean {
  return luminance(ink) > 0.5;
}

/** Whether the surface is dark (its words light): no lift shadow there, and night-twin dots. */
export function surfaceIsDark(theme: Theme): boolean {
  return onDark(theme.ink);
}

/**
 * A page's favicon slot, as the canvas draws it: the page's own favicon
 * (Chrome's image, or a stub mark `mark:<name>`), or the globe when it has
 * none. Never a letter tile (docs/decisions.md, "No tiles").
 */
export function Favicon({ favicon, size = 16 }: { favicon?: string; size?: number }): React.ReactElement {
  const theme = useTheme();
  const [failed, setFailed] = useState<string | null>(null);
  const file = favicon && !favicon.startsWith("mark:") && failed !== favicon ? faviconFile(favicon) : null;
  if (file) {
    return (
      <View style={{ width: size, height: size, flexShrink: 0 }}>
        <Image
          source={file}
          resizeMode="contain"
          onError={() => setFailed(favicon ?? null)}
          style={{ width: size, height: size, borderRadius: Math.round(size / 8) }}
        />
      </View>
    );
  }
  const name = markOf(favicon) ?? "globe";
  const dark = onDark(theme.ink);
  return (
    <View style={{ width: size, height: size, flexShrink: 0 }}>
      {MARKS[name].map((layer, index) => (
        <View
          // biome-ignore lint/suspicious/noArrayIndexKey: a mark's fixed layers
          key={index}
          style={{ position: "absolute", top: 0, left: 0 }}
        >
          <Svg
            markup={markSvg(layer)}
            size={size}
            color={name === "globe" ? theme.mute : dark ? layer.dark : layer.light}
          />
        </View>
      ))}
    </View>
  );
}

export function IconButton({
  icon,
  label,
  onPress,
  enabled = true,
  on = false,
  size = HEIGHT.small,
}: {
  icon: IconName;
  label: string;
  onPress?: () => void;
  enabled?: boolean;
  /** Shown pressed in (a toggle that is on). */
  on?: boolean;
  size?: number;
}): React.ReactElement {
  const theme = useTheme();
  return (
    <View
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={enabled ? onPress : undefined}
      style={{
        width: size,
        height: size,
        flexShrink: 0,
        borderRadius: RADIUS.pill,
        alignItems: "center",
        justifyContent: "center",
        backgroundColor: on ? theme.accentWash : undefined,
        hoverBackgroundColor: enabled ? theme.fieldHover : undefined,
        opacity: enabled ? 1 : 0.4,
      }}
    >
      <Icon name={icon} size={Math.round(size * 0.64)} color={on ? theme.accentInk : theme.mute} weight={on ? "fill" : "regular"} />
    </View>
  );
}

/**
 * The glass's tint, laid over a material view while the compositor draws
 * its glass (mirin paints no `backgroundColor` on a material view then):
 * the view's first child, filling it under everything else. Nothing when
 * `color` is null.
 */
export function GlassTint({ color, radius = 0 }: { color: string | null; radius?: number }): React.ReactElement | null {
  if (color === null) return null;
  return (
    <View style={{ position: "absolute", top: 0, left: 0, right: 0, bottom: 0, borderRadius: radius, backgroundColor: color }} />
  );
}

/** The icon a Space wears: its own, the robot for an agent's, else the house. */
export function spaceIconName(space: Pick<Space, "icon" | "agent">): IconName {
  return space.icon ?? (space.agent ? "robot" : "house");
}

/**
 * A Space's icon, bare (no tile): filled and in its colour when it is the
 * one showing (`on`), else regular in the quiet ink. An agent's is in
 * Blueberry (docs/decisions.md, "Colour only where it counts").
 */
export function SpaceMark({
  space,
  size = 18,
  on = true,
}: {
  space: Pick<Space, "color" | "icon" | "agent">;
  size?: number;
  on?: boolean;
}): React.ReactElement {
  const theme = useTheme();
  const dark = surfaceIsDark(theme);
  const color = space.agent ? (dark ? BLUEBERRY.dark : BLUEBERRY.light) : spaceInk(space.color, dark, theme.toolbar);
  const weight: IconWeight = on ? "fill" : "regular";
  return <Icon name={spaceIconName(space)} size={size} color={on ? color : theme.mute} weight={weight} />;
}

export function SheetButton({
  label,
  kind = "plain",
  enabled = true,
  onPress,
}: {
  label: string;
  kind?: "plain" | "primary" | "danger";
  enabled?: boolean;
  onPress: () => void;
}): React.ReactElement {
  const theme = useTheme();
  const fill = kind === "primary" ? theme.accent : kind === "danger" ? theme.dangerFill : theme.field;
  return (
    <View
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled: !enabled }}
      onPress={enabled ? onPress : undefined}
      style={{
        height: 34,
        paddingHorizontal: SPACE.lg,
        borderRadius: RADIUS.pill,
        alignItems: "center",
        justifyContent: "center",
        backgroundColor: fill,
        hoverBackgroundColor: kind === "plain" ? theme.fieldHover : undefined,
        opacity: enabled ? 1 : 0.4,
      }}
    >
      <Text style={{ fontSize: TYPE.row, fontWeight: "semibold", color: kind === "plain" ? theme.ink : "#FFFFFF" }}>{label}</Text>
    </View>
  );
}

/**
 * A shortcut as keycaps: "⌃2" as ⌃ and 2, "Alt+2" as Alt and 2 (the
 * SpacesWays and SpacesAll boards). Mac shortcuts keep their modifiers and
 * letter together, like a single menu key equivalent.
 */
export function Keycaps({ label, mac = false, whole = mac }: { label: string; whole?: boolean; mac?: boolean }): React.ReactElement {
  const theme = useTheme();
  // "Esc" and other named keys stay one cap (`whole`); "Ctrl+T" splits at its pluses.
  const keys = whole ? [label] : label.includes("+") ? label.split("+") : [...label];
  return (
    <View style={{ flexDirection: "row", gap: 3 }}>
      {keys.map((key, index) => (
        <View
          key={`${index}${key}`}
          style={{
            minWidth: mac ? 20 : 18,
            height: mac ? 20 : 18,
            paddingHorizontal: 4,
            borderRadius: 5,
            borderWidth: 1,
            borderColor: theme.line,
            backgroundColor: theme.panelHover,
            alignItems: "center",
            justifyContent: "center",
          }}
        >
          <Text style={{ fontSize: mac ? 12 : 11, fontWeight: mac ? "medium" : "semibold", color: theme.mute }}>{key}</Text>
        </View>
      ))}
    </View>
  );
}
