/**
 * Typing on a TV: the command bar's query (`state.command`), typed on a grid of keys with the ring
 * (`state/tv-keys.ts`), its matches a row over the keys (`tvSuggestions`: the command bar's own
 * items, so a tab already open and the history answer here as they do on a desktop). A keyboard
 * types into it too.
 */
import { Text, View } from "@mirinjs/metal";
import type { Platform } from "../../platform.ts";
import type { CommandItem } from "../../state/commands.ts";
import { tvSuggestions } from "../../state/tv.ts";
import { TV_KEY_ROWS, type TvKeyCap } from "../../state/tv-keys.ts";
import type { RingAt } from "../../state/tv-ring.ts";
import type { BrowserState } from "../../state/types.ts";
import { RADIUS, useTheme } from "../../theme.ts";
import { TV_KEY_SIZE, TV_RING_ROOM, TV_SPACE, TV_TYPE } from "../../theme-tv.ts";
import { Icon, type IconName } from "../icons.tsx";
import { Favicon } from "../parts.tsx";
import { Ringed, TvScreenFrame } from "./parts.tsx";
import { usePt } from "./scale.tsx";

export const TYPING_HINT = "Press to type · Back deletes · Hold Back to clear";
export const TYPING_PLACEHOLDER = "Search or type an address";

/** The grid's width: ten columns, each with its ring's room, and the gaps between. */
const GRID = 10 * (TV_KEY_SIZE.column + 2 * TV_RING_ROOM) + 9 * TV_KEY_SIZE.gap;
/** A key's width inside its ring: `span` columns and the gaps and rings it covers. */
const keyWidth = (span: number): number => span * TV_KEY_SIZE.column + (span - 1) * (TV_KEY_SIZE.gap + 2 * TV_RING_ROOM);

const WORDS: Record<Exclude<TvKeyCap["kind"], "text">, { label: string; icon?: IconName }> = {
  space: { label: "Space" },
  delete: { label: "Delete" },
  go: { label: "Go", icon: "forward" },
};

export function TvTyping({ state, platform, at, onPick }: { state: BrowserState; platform: Platform; at: RingAt; onPick: (at: RingAt) => void }): React.ReactElement {
  const pt = usePt();
  const query = state.command?.query ?? "";
  const suggestions = tvSuggestions(state, platform);
  return (
    <TvScreenFrame hint={TYPING_HINT}>
      <View style={{ flex: 1, alignItems: "center", justifyContent: "center" }}>
        <View style={{ width: pt(GRID), gap: pt(TV_SPACE.sm) }}>
          <Field query={query} />
          <View style={{ flexDirection: "row", gap: pt(TV_KEY_SIZE.gap), height: pt(TV_KEY_SIZE.suggestion + 2 * TV_RING_ROOM) }}>
            {suggestions.map((item, column) => (
              <Suggestion key={item.id} item={item} on={at.row === -1 && Math.min(at.column, suggestions.length - 1) === column} onPress={() => onPick({ row: -1, column })} />
            ))}
          </View>
          <View style={{ gap: pt(TV_KEY_SIZE.gap) }}>
            {TV_KEY_ROWS.map((keys, row) => (
              // biome-ignore lint/suspicious/noArrayIndexKey: the keys' rows are fixed
              <View key={row} style={{ flexDirection: "row", gap: pt(TV_KEY_SIZE.gap) }}>
                {keys.map((key, column) => (
                  // biome-ignore lint/suspicious/noArrayIndexKey: a row's keys are fixed
                  <Key key={column} cap={key} on={at.row === row && at.column === column} onPress={() => onPick({ row, column })} />
                ))}
              </View>
            ))}
          </View>
        </View>
      </View>
    </TvScreenFrame>
  );
}

/** What is typed, in the search pill, a caret after it. */
function Field({ query }: { query: string }): React.ReactElement {
  const theme = useTheme();
  const pt = usePt();
  return (
    <View
      accessibilityLabel={query === "" ? TYPING_PLACEHOLDER : `Typed: ${query}`}
      style={{
        height: pt(TV_KEY_SIZE.field),
        marginLeft: pt(TV_RING_ROOM),
        marginRight: pt(TV_RING_ROOM),
        flexDirection: "row",
        alignItems: "center",
        gap: pt(TV_SPACE.md),
        paddingHorizontal: pt(TV_SPACE.lg),
        borderRadius: RADIUS.pill,
        backgroundColor: theme.pageField,
        borderWidth: 1,
        borderColor: theme.pageLine,
      }}
    >
      <Icon name="search" size={pt(TV_TYPE.field)} color={theme.mute} />
      <View style={{ flexShrink: 1, flexDirection: "row", alignItems: "center", gap: pt(TV_KEY_SIZE.caret) }}>
        {query === "" ? null : (
          <Text numberOfLines={1} style={{ fontSize: pt(TV_TYPE.field), fontWeight: "medium", color: theme.ink }}>
            {query}
          </Text>
        )}
        <View style={{ width: pt(TV_KEY_SIZE.caret), height: pt(TV_TYPE.field), flexShrink: 0, backgroundColor: theme.accentInk }} />
        {query === "" ? (
          <Text numberOfLines={1} style={{ fontSize: pt(TV_TYPE.field), fontWeight: "medium", color: theme.mute }}>
            {TYPING_PLACEHOLDER}
          </Text>
        ) : null}
      </View>
    </View>
  );
}

function Suggestion({ item, on, onPress }: { item: CommandItem; on: boolean; onPress: () => void }): React.ReactElement {
  const theme = useTheme();
  const pt = usePt();
  const mark = pt(TV_KEY_SIZE.suggestionMark);
  return (
    <Ringed on={on} label={item.label} onPress={onPress} grow>
      <View
        style={{
          height: pt(TV_KEY_SIZE.suggestion),
          flexDirection: "row",
          alignItems: "center",
          gap: pt(TV_SPACE.sm),
          paddingHorizontal: pt(TV_SPACE.md),
          borderRadius: RADIUS.pill,
          backgroundColor: on ? theme.pageHover : theme.card,
        }}
      >
        {item.tab ? <Favicon {...(item.tab.favicon ? { favicon: item.tab.favicon } : {})} size={mark} /> : <Icon name={item.icon ?? "search"} size={mark} color={theme.mute} />}
        <View style={{ flex: 1 }}>
          <Text numberOfLines={1} style={{ fontSize: pt(TV_TYPE.label), fontWeight: "medium", color: on ? theme.ink : theme.ink2 }}>
            {item.label}
          </Text>
        </View>
      </View>
    </Ringed>
  );
}

function Key({ cap, on, onPress }: { cap: TvKeyCap; on: boolean; onPress: () => void }): React.ReactElement {
  const theme = useTheme();
  const pt = usePt();
  const words = cap.kind === "text" ? { label: cap.text } : WORDS[cap.kind];
  const go = cap.kind === "go";
  const ink = go ? theme.accentInk : on ? theme.ink : theme.ink2;
  return (
    <Ringed on={on} label={cap.kind === "text" ? cap.text : words.label} onPress={onPress}>
      <View
        style={{
          width: pt(keyWidth(cap.span)),
          height: pt(TV_KEY_SIZE.key),
          flexDirection: "row",
          alignItems: "center",
          justifyContent: "center",
          gap: pt(TV_SPACE.xs),
          borderRadius: RADIUS.pill,
          backgroundColor: on ? theme.pageHover : theme.pageField,
        }}
      >
        {"icon" in words && words.icon ? <Icon name={words.icon} size={pt(TV_TYPE.key)} color={ink} /> : null}
        <Text numberOfLines={1} style={{ fontSize: pt(cap.kind === "text" ? TV_TYPE.key : TV_TYPE.body), fontWeight: "semibold", color: ink }}>
          {words.label}
        </Text>
      </View>
    </Ringed>
  );
}
