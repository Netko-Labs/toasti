/** Small pieces the shell repeats. */
import { Text, View } from "@mirinjs/metal";
import { useTheme } from "../theme.ts";
import { Icon, type IconName } from "./icons.tsx";

/** A site's stand-in favicon: a letter on its color. */
export function Favicon({ color, letter, size = 16 }: { color: string; letter: string; size?: number }): React.ReactElement {
  return (
    <View
      style={{
        width: size,
        height: size,
        borderRadius: Math.round(size / 4),
        backgroundColor: color,
        alignItems: "center",
        justifyContent: "center",
        flexShrink: 0,
      }}
    >
      <Text style={{ color: "#FFFFFF", fontSize: Math.round(size * 0.62), fontWeight: "bold" }}>{letter}</Text>
    </View>
  );
}

export function IconButton({
  icon,
  label,
  onPress,
  enabled = true,
  on = false,
  size = 26,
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
        borderRadius: 6,
        alignItems: "center",
        justifyContent: "center",
        backgroundColor: on ? theme.field : undefined,
        hoverBackgroundColor: enabled ? theme.fieldHover : undefined,
        opacity: enabled ? 1 : 0.4,
      }}
    >
      <Icon name={icon} size={Math.round(size * 0.62)} color={theme.mute} />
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
