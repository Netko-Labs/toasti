/**
 * Now playing (docs/decisions.md, 2026-12-11): a row at the foot of the sidebar, over the Spaces,
 * for a tab playing that isn't the one in front, in any Space. Pressed, it opens into a card:
 * the artwork, the title and site, play or pause, previous and next when the page offers them,
 * mute, and the way to the tab. With several playing, the latest is in front and a count lists
 * the others, two at a time before they scroll; the card folds back to its row before the tabs
 * keep less than three rows. With the sidebar hidden, a pill shows for 6 s over the page when
 * playback starts or changes, once the sidebar has slid away. Picture in picture isn't offered
 * until a PiP window shows under the shell (the design picks of 2026-12-11).
 * The model is `state/now-playing.ts`; Chrome's side is the bridge's `media` (docs/bridge.md).
 */
import { Image, Text, View } from "@mirinjs/metal";
import { createContext, useContext, useEffect, useMemo, useRef, useState } from "react";
import type { Engine } from "../bridge/engine.ts";
import type { EngineCommand, TabMedia } from "../bridge/protocol.ts";
import { faviconFile } from "../favicon-files.ts";
import type { GlassLook } from "../glass.ts";
import { engineId, tabId } from "../state/engine-tabs.ts";
import {
  controlsOf,
  type Heards,
  hear,
  type MediaByTab,
  nextExpiry,
  PILL_MS,
  pillKey,
  type Source,
  sources as sourcesOf,
  stateLabel,
  subtitleOf,
  titleOf,
} from "../state/now-playing.ts";
import { STUB_VIDEO_STARTS_MS, stubMedia } from "../state/stub.ts";
import type { Action, BrowserState } from "../state/types.ts";
import { HEIGHT, RADIUS, SHADOW, SPACE, TYPE, useTheme } from "../theme.ts";
import { Icon, type IconName } from "./icons.tsx";
import { Favicon, GlassTint } from "./parts.tsx";

type Dispatch = (action: Action) => void;
type MediaCommand = Extract<EngineCommand, { type: "media" }>["action"];

export interface NowPlayingModel {
  /** What the widget shows, the latest to start first. */
  sources: Source[];
  /** Plays, pauses or skips in a tab; null when Chrome can't (stub, or a Chrome before `media`). */
  control: ((tab: string, action: MediaCommand) => void) | null;
  /** The source the pill shows, while it does (the sidebar hidden). */
  pill: Source | null;
}

export const NowPlayingContext = createContext<NowPlayingModel>({ sources: [], control: null, pill: null });

/**
 * The widget's model from Chrome's media sessions and the shell's tabs. `hidden`: the sidebar is
 * (a peek cancels the pill); `gone`: it has slid off the window too. A pill for a change while it
 * still slides away waits for that, and its 6 s start then (`pill-after-slide`).
 */
export function useNowPlaying(
  engine: Engine | undefined,
  state: BrowserState,
  hidden: boolean,
  gone = hidden,
): NowPlayingModel {
  // The stub's playing tabs say what Chrome's sessions would.
  const [media, setMedia] = useState<MediaByTab>(() => (engine ? new Map<string, TabMedia>() : stubMedia()));
  // The stub's video starts a moment after the shell does.
  useEffect(() => {
    if (engine) return;
    const timer = setTimeout(
      () =>
        setMedia((now) => {
          const video = now.get("knife");
          return video ? new Map(now).set("knife", { ...video, state: "playing" }) : now;
        }),
      STUB_VIDEO_STARTS_MS,
    );
    return () => clearTimeout(timer);
  }, [engine]);
  useEffect(
    () =>
      engine?.onMedia((m) =>
        setMedia((now) => {
          const next = new Map(now);
          next.set(tabId(m.tab), m);
          return next;
        }),
      ),
    [engine],
  );
  // When each tab started and stopped playing, moved on as the tabs and their sessions change.
  const heardRef = useRef<Heards>(new Map());
  const heards = useMemo(() => {
    heardRef.current = hear(heardRef.current, state.spaces, media, Date.now());
    return heardRef.current;
  }, [state.spaces, media]);
  // A paused source goes after a while: the widget is drawn again then.
  const [tick, setTick] = useState(0);
  useEffect(() => {
    const now = Date.now();
    const at = nextExpiry(heards, now);
    if (at === null) return;
    const timer = setTimeout(() => setTick((n) => n + 1), at - now + 50);
    return () => clearTimeout(timer);
  }, [heards, tick]);
  // biome-ignore lint/correctness/useExhaustiveDependencies: `tick` redraws when a paused source goes
  const list = useMemo(() => sourcesOf(state, heards, media, Date.now()), [state, heards, media, tick]);
  // The pill: shown for `PILL_MS` when the front source starts or changes, while the sidebar is hidden.
  const key = pillKey(list[0]);
  const lastKey = useRef<string | null>(null);
  const [pillTab, setPillTab] = useState<string | null>(null);
  useEffect(() => {
    // The sidebar out (pinned, or a peek) puts the pill away.
    if (!hidden) setPillTab(null);
    if (key === lastKey.current) return;
    lastKey.current = key;
    setPillTab(key === null || !hidden ? null : (key.split("\n")[0] ?? null));
  }, [key, hidden]);
  const showing = hidden && gone && pillTab !== null;
  useEffect(() => {
    if (!showing) return;
    const timer = setTimeout(() => setPillTab(null), PILL_MS);
    return () => clearTimeout(timer);
  }, [showing, pillTab]);
  const canControl = engine?.features().has("media") === true;
  const control = useMemo(() => {
    if (!engine) {
      // The stub plays and pauses its own pretend sessions.
      return (tab: string, action: MediaCommand) =>
        setMedia((now) => {
          const m = now.get(tab);
          if (!m || (action !== "play" && action !== "pause")) return now;
          return new Map(now).set(tab, { ...m, state: action === "play" ? "playing" : "paused" });
        });
    }
    return canControl
      ? (tab: string, action: MediaCommand) => {
          const id = engineId(tab);
          if (id !== null) engine.send({ type: "media", tab: id, action });
        }
      : null;
  }, [engine, canControl]);
  const pill = showing ? (list.find((s) => s.tab.id === pillTab) ?? null) : null;
  return { sources: list, control, pill };
}

/** The tabs keep at least three rows: the card folds back to its row before they would keep less. */
export const TABS_FLOOR = 3 * HEIGHT.row + 2 * SPACE.xs;
/** The others playing, listed: two rows, then they scroll (`bounded-list`). */
export const OTHERS_MAX = 2 * HEIGHT.row + SPACE.xs;

/**
 * Whether the opened card fits: the tabs' room (`tabsHeight`, as laid out, the card drawn or not:
 * `drawn`) less what the card takes over its row (`extra`) keeps `TABS_FLOOR`. Unknown room: it fits.
 */
export function cardFits(tabsHeight: number | null, extra: number, drawn: boolean): boolean {
  if (tabsHeight === null) return true;
  return tabsHeight + (drawn ? extra : 0) - extra >= TABS_FLOOR;
}

/** The widget at the sidebar's foot: a pill that opens into a card, and the others, counted. */
export function SidebarNowPlaying({
  dispatch,
  tabsHeight = null,
}: {
  dispatch: Dispatch;
  /** The tabs' room as laid out, to fold the card before they keep less than three rows. */
  tabsHeight?: number | null;
}): React.ReactElement | null {
  const theme = useTheme();
  const { sources, control } = useContext(NowPlayingContext);
  const [open, setOpen] = useState(false);
  const [listing, setListing] = useState(false);
  // What the card takes over its row, once laid out (a guess until then), and whether it was drawn.
  const [extra, setExtra] = useState(80);
  const drawn = useRef(false);
  const front = sources[0];
  const card = open && cardFits(tabsHeight, extra, drawn.current);
  drawn.current = front !== undefined && card;
  if (!front) return null;
  const others = sources.slice(1);
  return (
    <View accessibilityLabel="Now playing" style={{ gap: SPACE.xs }}>
      {others.length > 0 ? (
      <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "flex-end", gap: SPACE.xs, minHeight: HEIGHT.small }}>
        {others.length > 0 ? (
          <View
            accessibilityRole="button"
            accessibilityLabel={listing ? "Hide the others playing" : `${others.length} more playing`}
            accessibilityState={{ expanded: listing }}
            onPress={() => setListing(!listing)}
            // A 28 px target of its own (`hit-targets`), round a 20 px chip.
            style={{ height: HEIGHT.small, paddingHorizontal: 2, justifyContent: "center" }}
          >
            <View
              style={{
                height: 20,
                paddingHorizontal: SPACE.sm - 2,
                borderRadius: RADIUS.chip,
                justifyContent: "center",
                hoverBackgroundColor: theme.fieldHover,
              }}
            >
              <Text style={{ fontSize: TYPE.caption, fontWeight: "semibold", color: theme.accentInk }}>
                {listing ? "Less" : `${others.length} more`}
              </Text>
            </View>
          </View>
        ) : null}
      </View>
      ) : null}
      {card ? (
        <Card
          source={front}
          control={control}
          dispatch={dispatch}
          onFold={() => setOpen(false)}
          onHeight={(height) => setExtra((was) => (Math.abs(was - (height - HEIGHT.row)) < 1 ? was : height - HEIGHT.row))}
        />
      ) : (
        <Row
          source={front}
          control={control}
          dispatch={dispatch}
          onPress={() => setOpen(true)}
          label={`${titleOf(front)}, ${stateLabel(front)}: open the player`}
          pill
        />
      )}
      {listing ? (
        <View accessibilityLabel="Others playing" style={{ gap: SPACE.xs, maxHeight: OTHERS_MAX, overflow: "scroll" }}>
          {others.map((source) => (
            <Row
              key={source.tab.id}
              source={source}
              control={control}
              dispatch={dispatch}
              onPress={() => dispatch({ type: "activate", tab: source.tab.id })}
              label={`${titleOf(source)}, ${stateLabel(source)}: go to the tab`}
            />
          ))}
        </View>
      ) : null}
    </View>
  );
}

/**
 * One source as a tab-like row: its artwork, its title, and play or pause
 * (or mute, with no player). The front one is the mockups' pill (`pill`):
 * its art, its title over where it plays, play or pause and next.
 */
function Row({
  source,
  control,
  dispatch,
  onPress,
  label,
  pill = false,
}: {
  source: Source;
  control: NowPlayingModel["control"];
  dispatch: Dispatch;
  onPress: () => void;
  label: string;
  pill?: boolean;
}): React.ReactElement {
  const theme = useTheme();
  const { toggle, next } = controlsOf(source);
  if (pill) {
    return (
      <View
        accessibilityRole="button"
        accessibilityLabel={label}
        onPress={onPress}
        style={{
          flexDirection: "row",
          alignItems: "center",
          gap: 10,
          height: 48,
          paddingLeft: 9,
          paddingRight: SPACE.sm,
          borderRadius: RADIUS.pill,
          backgroundColor: theme.field,
          hoverBackgroundColor: theme.fieldHover,
        }}
      >
        <Artwork source={source} size={30} />
        <View style={{ flex: 1, minWidth: 0, gap: 1 }}>
          <Text numberOfLines={1} style={{ fontSize: TYPE.caption, fontWeight: "semibold", color: theme.ink }}>
            {titleOf(source)}
          </Text>
          <Text numberOfLines={1} style={{ fontSize: 11, fontWeight: "medium", color: theme.mute }}>
            {subtitleOf(source)}
          </Text>
        </View>
        {toggle && control ? (
          <Tile
            icon={toggle}
            label={`${toggle === "play" ? "Play" : "Pause"} ${titleOf(source)}`}
            primary
            onPress={() => control(source.tab.id, toggle)}
          />
        ) : (
          <MuteTile source={source} dispatch={dispatch} />
        )}
        {next && control ? <Tile icon="next" label="Next" onPress={() => control(source.tab.id, "nextTrack")} plain /> : null}
      </View>
    );
  }
  return (
    <View
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      style={{
        flexDirection: "row",
        alignItems: "center",
        gap: SPACE.sm,
        height: 34,
        paddingLeft: 10,
        paddingRight: SPACE.xs,
        borderRadius: RADIUS.pill,
        hoverBackgroundColor: theme.fieldHover,
      }}
    >
      <Artwork source={source} size={24} />
      <View style={{ flex: 1 }}>
        <Text numberOfLines={1} style={{ fontSize: TYPE.row, color: theme.ink }}>
          {titleOf(source)}
        </Text>
      </View>
      {toggle && control ? (
        <Tile
          icon={toggle}
          label={`${toggle === "play" ? "Play" : "Pause"} ${titleOf(source)}`}
          onPress={() => control(source.tab.id, toggle)}
        />
      ) : (
        <MuteTile source={source} dispatch={dispatch} />
      )}
    </View>
  );
}

/** The front source opened: what plays and where, and its controls. */
function Card({
  source,
  control,
  dispatch,
  onFold,
  onHeight,
}: {
  source: Source;
  control: NowPlayingModel["control"];
  dispatch: Dispatch;
  onFold: () => void;
  onHeight: (height: number) => void;
}): React.ReactElement {
  const theme = useTheme();
  const { toggle, previous, next } = controlsOf(source);
  const title = titleOf(source);
  return (
    <View
      accessibilityLabel={`Playing: ${title}`}
      onLayout={(bounds) => onHeight(bounds.height)}
      style={{
        padding: SPACE.sm,
        gap: SPACE.sm,
        borderRadius: RADIUS.card,
        borderWidth: 1,
        borderColor: theme.line,
        backgroundColor: theme.active,
      }}
    >
      <View style={{ flexDirection: "row", alignItems: "center", gap: SPACE.sm }}>
        <Artwork source={source} size={40} />
        {/* Two lines of title and one of where it plays; the Space is in the heading above (`two-line-title`). */}
        <View style={{ flex: 1, gap: 2 }}>
          <View style={{ maxHeight: 2 * TITLE_LINE, overflow: "hidden" }}>
            <Text style={{ fontSize: TYPE.row, lineHeight: TITLE_LINE, fontWeight: "semibold", color: theme.activeInk }}>
              {title}
            </Text>
          </View>
          <Text numberOfLines={1} style={{ fontSize: TYPE.caption, color: theme.mute }}>
            {subtitleOf(source)}
          </Text>
        </View>
        <Tile icon="chevronDown" label="Fold the player" onPress={onFold} plain />
      </View>
      <View style={{ flexDirection: "row", alignItems: "center", gap: SPACE.xs }}>
        {previous && control ? (
          <Tile icon="previous" label="Previous" onPress={() => control(source.tab.id, "previousTrack")} />
        ) : null}
        {toggle && control ? (
          <Tile
            icon={toggle}
            label={toggle === "play" ? "Play" : "Pause"}
            primary
            onPress={() => control(source.tab.id, toggle)}
          />
        ) : null}
        {next && control ? <Tile icon="next" label="Next" onPress={() => control(source.tab.id, "nextTrack")} /> : null}
        <View style={{ flex: 1 }} />
        <MuteTile source={source} dispatch={dispatch} />
        <Tile icon="goTo" label={`Go to ${title}`} onPress={() => dispatch({ type: "activate", tab: source.tab.id })} />
      </View>
    </View>
  );
}

/** With the sidebar hidden: what just started playing, for a few seconds, over the page's corner. */
export function NowPlayingPill({
  source,
  dispatch,
  look,
}: {
  source: Source;
  dispatch: Dispatch;
  look: GlassLook;
}): React.ReactElement {
  const theme = useTheme();
  const title = titleOf(source);
  return (
    <View
      accessibilityRole="status"
      accessibilityLabel={`Started playing in ${source.space.name}: ${title}`}
      occlude
      material={look.material}
      materialTint={look.materialTint}
      style={{
        flexDirection: "row",
        alignItems: "center",
        gap: SPACE.sm,
        width: 300,
        padding: SPACE.xs + 2,
        paddingLeft: SPACE.md,
        borderRadius: RADIUS.pill,
        borderWidth: 1,
        borderColor: theme.popLine,
        backgroundColor: look.solid,
        shadow: SHADOW.pop,
      }}
    >
      <GlassTint color={look.tint} radius={RADIUS.pill} />
      <Artwork source={source} size={28} />
      <View style={{ flex: 1, gap: 2 }}>
        {/* The title in the row's type, the status in the caption's (`pill-type`). */}
        <Text numberOfLines={1} style={{ fontSize: TYPE.row, fontWeight: "semibold", color: theme.ink }}>
          {title}
        </Text>
        <Text numberOfLines={1} style={{ fontSize: TYPE.caption, color: theme.mute }}>
          {`Started playing in ${source.space.name}`}
        </Text>
      </View>
      <MuteTile source={source} dispatch={dispatch} />
      <Tile icon="goTo" label={`Go to ${title}`} onPress={() => dispatch({ type: "activate", tab: source.tab.id })} />
    </View>
  );
}

/** A line of the card's title. */
const TITLE_LINE = 17;

/** The track's artwork (softly rounded), or the tab's favicon, bare. */
function Artwork({ source, size }: { source: Source; size: number }): React.ReactElement {
  const theme = useTheme();
  const [failed, setFailed] = useState<string | null>(null);
  const artwork = source.media?.artwork ?? "";
  const file = artwork !== "" && failed !== artwork ? faviconFile(artwork) : null;
  const radius = RADIUS.item;
  if (file) {
    return (
      <View style={{ width: size, height: size, borderRadius: radius, overflow: "hidden", flexShrink: 0 }}>
        <Image source={file} resizeMode="cover" onError={() => setFailed(artwork)} style={{ width: size, height: size, borderRadius: radius }} />
      </View>
    );
  }
  return (
    <View
      style={{
        width: size,
        height: size,
        alignItems: "center",
        justifyContent: "center",
        flexShrink: 0,
      }}
    >
      <Favicon favicon={source.tab.favicon} size={Math.round(size * 0.7)} />
    </View>
  );
}

function MuteTile({ source, dispatch }: { source: Source; dispatch: Dispatch }): React.ReactElement {
  const muted = source.tab.muted === true;
  return (
    <Tile
      icon={muted ? "muted" : "sound"}
      label={muted ? `Unmute ${titleOf(source)}` : `Mute ${titleOf(source)}`}
      on={muted}
      onPress={() => dispatch({ type: "mute", tab: source.tab.id, muted: !muted })}
    />
  );
}

/**
 * A control, a bare icon in a circle that lights when hovered: the main one (`primary`) is the
 * filled icon in the ink, the others regular; one that is on (`on`) is quieter.
 */
function Tile({
  icon,
  label,
  onPress,
  enabled = true,
  primary = false,
  plain = false,
  on = false,
}: {
  icon: IconName;
  label: string;
  onPress?: () => void;
  enabled?: boolean;
  primary?: boolean;
  plain?: boolean;
  on?: boolean;
}): React.ReactElement {
  const theme = useTheme();
  const size = HEIGHT.small;
  const fill = on && !plain ? theme.field : undefined;
  return (
    <View
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled: !enabled }}
      onPress={enabled ? onPress : undefined}
      style={{
        width: size,
        height: size,
        borderRadius: RADIUS.pill,
        alignItems: "center",
        justifyContent: "center",
        backgroundColor: fill,
        hoverBackgroundColor: enabled ? theme.fieldHover : undefined,
        opacity: enabled ? 1 : 0.4,
        flexShrink: 0,
      }}
    >
      <Icon name={icon} size={15} color={on ? theme.mute : theme.ink} weight={primary ? "fill" : "regular"} />
    </View>
  );
}
