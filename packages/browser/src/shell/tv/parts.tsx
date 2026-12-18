/** The pieces the TV's screens share: the ring, a screen's ground with its hint line, a favicon's plate. */
import { Text, View } from "@mirinjs/metal";
import { RADIUS, useTheme } from "../../theme.ts";
import { TV_RING, TV_RING_ROOM, TV_SAFE, TV_SPACE, TV_TYPE } from "../../theme-tv.ts";
import { usePt } from "./scale.tsx";

/**
 * A thing the ring can be on: its room for the ring is always there (so nothing moves when the
 * ring comes), and the ring is the focus ring's colour, a gap out from the thing's own edge.
 * A pointer may press it too.
 */
export function Ringed({
  on,
  label,
  radius = RADIUS.pill,
  onPress,
  grow = false,
  children,
}: {
  on: boolean;
  label: string;
  /** The corner of what is inside, in pixels; a pill by default. */
  radius?: number;
  onPress?: () => void;
  /** It takes its row's free width: a share of it (a key two columns wide takes two), true for one. */
  grow?: boolean | number;
  children: React.ReactNode;
}): React.ReactElement {
  const theme = useTheme();
  const pt = usePt();
  return (
    <View
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ selected: on }}
      onPress={onPress}
      style={{
        ...(grow ? { flex: grow === true ? 1 : grow } : { flexShrink: 0 }),
        padding: pt(TV_RING.gap),
        borderWidth: pt(TV_RING.line),
        borderColor: on ? theme.focus : "transparent",
        borderRadius: radius >= RADIUS.pill ? RADIUS.pill : radius + pt(TV_RING_ROOM),
      }}
    >
      {children}
    </View>
  );
}

/** A screen of Toasti's own: its page's ground edge to edge, the content inside the TV's safe edges, the hint at the foot. */
export function TvScreenFrame({ hint, children }: { hint: string; children: React.ReactNode }): React.ReactElement {
  const theme = useTheme();
  const pt = usePt();
  return (
    <View occlude style={{ position: "absolute", top: 0, left: 0, right: 0, bottom: 0, backgroundColor: theme.page, paddingHorizontal: pt(TV_SAFE.x), paddingVertical: pt(TV_SAFE.y) }}>
      <View style={{ flex: 1 }}>{children}</View>
      <TvHint text={hint} />
    </View>
  );
}

/** What the remote does here, said once at the foot. */
export function TvHint({ text }: { text: string }): React.ReactElement {
  const theme = useTheme();
  const pt = usePt();
  return (
    <View style={{ paddingTop: pt(TV_SPACE.sm) }}>
      {/* A one-line text is as wide as its box (mirin): its words are centred in it. */}
      <Text numberOfLines={1} style={{ fontSize: pt(TV_TYPE.hint), fontWeight: "medium", color: theme.mute, textAlign: "center" }}>
        {text}
      </Text>
    </View>
  );
}

/** A group's name over its tiles. */
export function TvHeading({ text }: { text: string }): React.ReactElement {
  const theme = useTheme();
  const pt = usePt();
  return (
    <View style={{ paddingLeft: pt(TV_RING_ROOM), paddingBottom: pt(TV_SPACE.xs) }}>
      <Text numberOfLines={1} style={{ fontSize: pt(TV_TYPE.heading), fontWeight: "semibold", color: theme.mute }}>
        {text}
      </Text>
    </View>
  );
}

/** The cells a row has no tile for, so a short row's tiles keep the width a full row's have. */
export function TvRowRest({ cells }: { cells: number }): React.ReactElement {
  return (
    <>
      {Array.from({ length: Math.max(0, cells) }, (_, index) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: empty cells, in order
        <View key={index} style={{ flex: 1 }} />
      ))}
    </>
  );
}
