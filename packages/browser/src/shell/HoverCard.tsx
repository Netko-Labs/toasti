/**
 * The card beside the sidebar for what the pointer rests on: the whole title and the whole
 * address, which the sidebar's rows cut. It takes no pointer and no keys, and a screen reader has
 * the same words in the row's own name.
 */
import { Text, View } from "@mirinjs/metal";
import { showAddress } from "../state/address.ts";
import type { SidebarSide } from "../state/types.ts";
import { RADIUS, SHADOW, SPACE, TYPE, useTheme } from "../theme.ts";
import type { HoverTarget } from "./hover-card.ts";

const WIDTH = 340;
const GAP = 8;
const EDGE = 8;
/** Letters shown before a title or a path is cut: about four lines, and about ten. */
const MOST_TITLE = 160;
const MOST_REST = 520;

/** Cut in the middle, so an address keeps both what it is and how it ends. */
export function cutMiddle(text: string, most: number): string {
  if (text.length <= most) return text;
  const end = Math.floor((most - 1) / 3);
  return `${text.slice(0, most - 1 - end)}…${text.slice(-end)}`;
}

/** Where the card stands: beside the sidebar, level with the row, growing towards the window's middle. */
export function cardPlace(o: {
  at: HoverTarget["at"];
  side: SidebarSide;
  /** From the window's edge to past the sidebar. */
  beside: number;
  windowWidth: number;
  windowHeight: number;
}): Record<string, number> {
  const width = Math.min(WIDTH, Math.max(160, o.windowWidth - o.beside - GAP - EDGE));
  const low = o.at.y + o.at.height / 2 > o.windowHeight / 2;
  return {
    [o.side]: o.beside + GAP,
    maxWidth: width,
    ...(low ? { bottom: Math.max(EDGE, o.windowHeight - o.at.y - o.at.height) } : { top: Math.max(EDGE, o.at.y) }),
  };
}

export function HoverCard({ card, place }: { card: HoverTarget; place: Record<string, number> }): React.ReactElement {
  const theme = useTheme();
  const { host, rest } = showAddress(card.url);
  const titled = card.title.trim() !== "" && card.title !== host;
  return (
    <View
      style={{
        position: "absolute",
        ...place,
        gap: SPACE.xs,
        paddingVertical: 10,
        paddingHorizontal: SPACE.md,
        borderRadius: RADIUS.frame,
        borderWidth: 1,
        borderColor: theme.popLine,
        backgroundColor: theme.panel,
        shadow: SHADOW.pop,
      }}
    >
      {titled ? (
        <Text style={{ fontSize: TYPE.body, fontWeight: "semibold", color: theme.ink }}>
          {cutMiddle(card.title, MOST_TITLE)}
        </Text>
      ) : null}
      {host === "" ? null : (
        <Text style={{ fontSize: TYPE.row, fontWeight: "medium", color: titled ? theme.ink2 : theme.ink }}>
          {cutMiddle(host, MOST_REST)}
        </Text>
      )}
      {rest === "" ? null : (
        <Text style={{ fontSize: TYPE.caption, color: theme.mute }}>
          {cutMiddle(rest, MOST_REST)}
        </Text>
      )}
      {card.note ? <Text style={{ fontSize: TYPE.caption, fontWeight: "medium", color: theme.accentInk }}>{card.note}</Text> : null}
    </View>
  );
}
