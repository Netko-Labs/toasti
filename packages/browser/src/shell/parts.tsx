/** Small pieces the shell repeats. */
import { Image, Svg, Text, View } from "@mirinjs/metal";
import { useState } from "react";
import { faviconFile } from "../favicon-files.ts";
import { tileColor } from "../palette.ts";
import type { Space } from "../state/types.ts";
import { luminance } from "../glass.ts";
import { HEIGHT, RADIUS, SPACE, squircle, TYPE, type Theme, useTheme } from "../theme.ts";
import { Icon, type IconName } from "./icons.tsx";
import { MARKS, markOf, markSvg } from "./marks.ts";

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
 * none. Never a letter tile: those are for Spaces and agents (`LetterTile`).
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

/** A Space's or an agent's tile: its letter (or a line icon) in white on its colour, on a squircle. */
export function LetterTile({
  letter,
  icon,
  color,
  size = 24,
}: {
  letter: string;
  icon?: IconName;
  color: string;
  size?: number;
}): React.ReactElement {
  return (
    <View
      style={{
        width: size,
        height: size,
        borderRadius: squircle(size),
        backgroundColor: color,
        alignItems: "center",
        justifyContent: "center",
        flexShrink: 0,
      }}
    >
      {icon ? (
        <Icon name={icon} size={Math.round(size * 0.58)} color="#FFFFFF" />
      ) : (
        <Text style={{ color: "#FFFFFF", fontSize: size >= 24 ? 12 : Math.max(9, Math.round(size * 0.56)), fontWeight: "bold" }}>
          {letter}
        </Text>
      )}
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
        borderRadius: RADIUS.control,
        alignItems: "center",
        justifyContent: "center",
        backgroundColor: on ? theme.field : undefined,
        hoverBackgroundColor: enabled ? theme.fieldHover : undefined,
        opacity: enabled ? 1 : 0.4,
      }}
    >
      <Icon name={icon} size={Math.round(size * 0.58)} color={theme.mute} />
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

/** A Space's tile: its icon or first letter, white on its colour (shiso for agents). */
export function SpaceTile({ space, size = 20 }: { space: Pick<Space, "name" | "color" | "icon" | "agent">; size?: number }): React.ReactElement {
  const theme = useTheme();
  return (
    <LetterTile
      letter={(space.name.trim()[0] ?? "?").toUpperCase()}
      icon={space.icon ?? undefined}
      color={space.agent ? theme.agent : tileColor(space.color)}
      size={size}
    />
  );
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
  const fill = kind === "primary" ? theme.accent : kind === "danger" ? theme.danger : theme.field;
  return (
    <View
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled: !enabled }}
      onPress={enabled ? onPress : undefined}
      style={{
        height: HEIGHT.row,
        paddingHorizontal: SPACE.lg,
        borderRadius: RADIUS.control,
        alignItems: "center",
        justifyContent: "center",
        backgroundColor: fill,
        hoverBackgroundColor: kind === "plain" ? theme.fieldHover : undefined,
        opacity: enabled ? 1 : 0.4,
      }}
    >
      <Text style={{ fontSize: TYPE.body, fontWeight: "semibold", color: kind === "plain" ? theme.ink : "#FFFFFF" }}>{label}</Text>
    </View>
  );
}
