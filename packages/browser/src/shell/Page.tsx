/**
 * Where the page goes. With Chrome as the engine it is Chrome's window, an
 * `<Embed>` showing the active tab; without, a stand-in drawn from the tab
 * (its site's color and name, lines for text) that says so.
 */
import { Embed, type EmbedHandle, type KeyDownInfo, Text, View } from "@mirinjs/metal";
import { useEffect, useRef, useState } from "react";
import { glanceRect, layoutHandles, layoutRects, MAIN, type Rect, type SplitLayout } from "../state/split.ts";
import type { Action, Tab } from "../state/types.ts";
import { RADIUS, SPACE, TYPE, useTheme } from "../theme.ts";
import { Favicon } from "./parts.tsx";
import { PANE_RADIUS, PaneChrome, SplitGrip } from "./Split.tsx";
import { GlanceLayer } from "./Glance.tsx";
import type { Platform } from "../platform.ts";
import { MAX_PANES } from "../state/panes.ts";
import { type Box, type Owners, sameOwners } from "../state/popups.ts";

/** The Glance's place, for its embed's box (a pane's is its tab, the page area's `MAIN`). */
const GLANCE = "glance:";

const LINE_WIDTHS = [92, 85, 96, 70, 88, 64, 90, 78];

export function Page({
  tab,
  pageSocket,
  panes = [],
  glance = null,
  onReload,
  engineGone = false,
  onRestart,
  own,
  passKeys,
  focus,
  keysBack,
  keysAway,
  square = false,
  layout = null,
  keyed,
  dispatch,
  handleKeys,
  onBox,
  dropHint = false,
  platform = "linux",
  onOwners,
}: {
  /**
   * The pages that show and take input, by tab, each with its embed's painted box in window
   * pixels: where their popups go (`state/popups.ts`). Under a Glance, the Glance alone. Told when it changes.
   */
  onOwners?: (owners: Owners) => void;
  /** For the keys a Glance shows under its card. */
  platform?: Platform;
  /** The page area's box in window pixels, as it is painted (a tab dropped there opens in split view). */
  onBox?: (box: { x: number; y: number; width: number; height: number }) => void;
  /** A dragged tab is over the page: it says where the tab would go. */
  dropHint?: boolean;
  /** Where the page and its panes go (`state/split.ts`, `splitOf`); none shows the page alone. */
  layout?: SplitLayout | null;
  /** The page to give the keys to, again each time `n` changes (`BrowserState.paneFocus`). */
  focus?: { tab: string; n: number };
  /** The page whose menu or dialog was answered: it gets the keys back, as `n` changes. */
  keysBack?: { tab: string; n: number };
  /** While true no page has the keyboard: a screen of the shell's own is over them (a TV's menu, its keys). */
  keysAway?: boolean;
  /** The page is the whole screen (a TV): its corners are the screen's, square. */
  square?: boolean;
  /** The page with the keys, as the layout names it (`MAIN` or a pane's tab): its ring and toolbar show. */
  keyed?: string;
  /** What the split's toolbar, handles and stand-ins do. */
  dispatch?: (action: Action) => void;
  /** A handle with the keyboard answers the arrows here; the window's keys ask it first (`Split.tsx`). */
  handleKeys?: { current: ((key: KeyDownInfo) => boolean) | null };
  tab: Tab | null;
  /** One of Toasti's own pages, drawn in the page's place (the tab is `toasti:`, `state/internal.ts`). */
  own?: React.ReactNode;
  pageSocket?: string;
  /**
   * Tabs shown beside the page and over it, each its own Chrome window's embed (`state/panes.ts`),
   * or on the stub its stand-in. Laid out by `layout` with a handle between each two (`Split.tsx`),
   * and a Glance in its card (`glanceRect`).
   */
  panes?: readonly Tab[];
  glance?: Tab | null;
  /** The shell's shortcuts, which skip the page while it has the keys (`pass-keys.ts`). */
  passKeys?: readonly string[];
  /** Reloads the shown tab (its "page crashed" offers it). */
  onReload?: () => void;
  /** Chrome itself stopped: the page area says so and offers `onRestart`. */
  engineGone?: boolean;
  onRestart?: () => void;
}): React.ReactElement {
  const embeds = useRef(new Map<string, EmbedHandle>());
  const focusN = focus?.n;
  useEffect(() => {
    if (!focus) return;
    embeds.current.get(focus.tab)?.focus();
    // A page the keys bring into view (one had the whole page) is an embed the host can give the
    // keys only once it is laid out: it is asked again a moment later (asking twice changes nothing).
    const again = setTimeout(() => embeds.current.get(focus.tab)?.focus(), 150);
    return () => clearTimeout(again);
  }, [focusN]);
  const backN = keysBack?.n;
  useEffect(() => {
    if (keysBack) embeds.current.get(keysBack.tab)?.focus();
  }, [backN]);
  useEffect(() => {
    if (keysAway) for (const embed of embeds.current.values()) embed.blur();
  }, [keysAway]);
  /** Keeps each embed's handle by its tab, for `focus`. */
  const handle = (id: string | undefined) => (embed: EmbedHandle | null) => {
    if (id === undefined) return;
    if (embed) embeds.current.set(id, embed);
    else embeds.current.delete(id);
  };
  const [area, setArea] = useState<{ width: number; height: number } | null>(null);
  // Each embed's painted box, by its place (the page area's own, a pane's, the Glance's): a box is
  // told only when it changes, so it is kept by place and given to whichever tab shows there now.
  const placed = useRef(new Map<string, Box>());
  const [, setPlaced] = useState(0);
  /** The tabs that show and take input, each with its place; decided as they're drawn. */
  const showing = useRef<{ tab: string; place: string }[]>([]);
  const told = useRef<Owners>(new Map());
  showing.current = [];
  useEffect(() => {
    const owners = new Map<string, Box>();
    for (const { tab: id, place: at } of showing.current) {
      const box = placed.current.get(at);
      if (box) owners.set(id, box);
    }
    if (sameOwners(owners, told.current)) return;
    told.current = owners;
    onOwners?.(owners);
  });
  /** Keeps where the embed at a place was painted, for its popups. */
  const place = (id: string) => (bounds: Box) => {
    const was = placed.current.get(id);
    if (was && sameOwners(new Map([[id, was]]), new Map([[id, bounds]]))) return;
    placed.current.set(id, { x: bounds.x, y: bounds.y, width: bounds.width, height: bounds.height });
    setPlaced((n) => n + 1);
  };
  const stub = pageSocket === undefined;
  const split = layout !== null && panes.length > 0;
  if (stub && !split && !glance) {
    return (
      <View style={{ flex: 1 }} onLayout={(bounds) => onBox?.(bounds)}>
        {own ? own : tab === null ? <NoTabs /> : <StubPage tab={tab} />}
        {dropHint ? <DropHint /> : null}
      </View>
    );
  }
  const rects = layout && area ? layoutRects(layout, area.width, area.height, SPACE.sm) : null;
  const handles = split && layout && area ? layoutHandles(layout, area.width, area.height, SPACE.sm) : [];
  // The page area's own page first, keyed by its place, so its embed (and Chrome's connection) stays.
  const pages: { page: string; tab: Tab | null; socket?: string }[] = [
    { page: MAIN, tab, ...(pageSocket !== undefined ? { socket: pageSocket } : {}) },
    ...panes.flatMap((pane) =>
      pane.pane?.socket ? [{ page: pane.id, tab: pane, socket: pane.pane.socket }] : stub ? [{ page: pane.id, tab: pane }] : [],
    ),
  ];
  const fill = { position: "absolute", left: 0, top: 0, right: 0, bottom: 0 } as const;
  const at = (rect: Rect) => ({ position: "absolute", left: rect.x, top: rect.y, width: rect.width, height: rect.height }) as const;
  const radius = square ? 0 : split ? PANE_RADIUS : RADIUS.card;
  // Under a Glance the split stays as it is, without its toolbar, ring or handles.
  const glancing = glance !== null && (Boolean(glance.pane?.socket) || stub);
  // Toasti's own page shows in the page area's place: the whole area, or its pane in a split.
  const ownInPane = split && own !== undefined && own !== null;
  // What takes input: the Glance over everything, or each page with an embed, unless a page of the
  // shell's own (or Chrome having stopped, or the page crashed) covers it.
  const glanceEmbed = glancing && glance?.pane?.socket ? glance.id : null;
  if (engineGone) showing.current = [];
  else if (glanceEmbed) showing.current = [{ tab: glanceEmbed, place: GLANCE }];
  else {
    showing.current = pages.flatMap(({ page, tab: shown, socket }) => {
      const drawn = rects ? rects.some((r) => r.page === page) : page === MAIN;
      const covered = page === MAIN && own !== undefined && own !== null;
      return drawn && socket !== undefined && shown && !covered ? [{ tab: shown.id, place: page }] : [];
    });
  }
  const closePane = (page: string, id: string | undefined): void => {
    if (!dispatch || id === undefined) return;
    dispatch({ type: "close", tab: id });
    if (page !== MAIN) dispatch({ type: "focusPane", tab: tab?.id ?? id });
  };
  // The embed stays while a Space is empty (Chrome still shows a tab), under
  // the empty Space's panel.
  return (
    <View style={{ flex: 1 }}>
      <View
        style={{ flex: 1 }}
        onLayout={(bounds) => {
          setArea({ width: bounds.width, height: bounds.height });
          onBox?.(bounds);
        }}
      >
        {pages.map(({ page, tab: shown, socket }) => {
          // Without a layout the page fills the area; a page another one has the whole area over isn't shown.
          const rect = rects ? rects.find((r) => r.page === page) : page === MAIN ? null : undefined;
          if (rect === undefined) return null;
          return (
            <View key={page} style={rect ? at(rect) : fill}>
              {/* Where the embed is painted, told by a box under it: a view with `onLayout` round an embed
                  stops the embed hearing the pointer once it is drawn again (seen with a new tab). */}
              {socket !== undefined ? <View style={fill} onLayout={place(page)} /> : null}
              {socket !== undefined ? (
                <Embed ref={handle(shown?.id)} socket={socket} passKeys={passKeys} style={{ flex: 1, borderRadius: radius }} />
              ) : shown ? (
                <StubPage tab={shown} radius={radius} onPress={dispatch && split ? () => dispatch({ type: "focusPane", tab: shown.id }) : undefined} />
              ) : null}
              {page === MAIN && ownInPane ? (
                <View style={{ ...fill, borderRadius: radius, overflow: "hidden" }}>{own}</View>
              ) : null}
              {split && layout && dispatch && keyed === page && !glancing ? (
                <PaneChrome
                  page={page}
                  layout={layout}
                  label={shown?.title || shown?.url || "Page"}
                  ring={layout.whole === undefined}
                  dispatch={dispatch}
                  onClose={() => closePane(page, shown?.id)}
                />
              ) : null}
            </View>
          );
        })}
        {dispatch && !glancing ? handles.map((h) => <SplitGrip key={`${h.path.join(".")}:${h.index}`} handle={h} dispatch={dispatch} keys={handleKeys} />) : null}
      </View>
      {glance && glancing ? (
        area && dispatch ? (
          <GlanceLayer glance={glance} area={area} canSplit={panes.length < MAX_PANES - 1} platform={platform} dispatch={dispatch}>
            {glance.pane?.socket ? (
              <>
                <View style={fill} onLayout={place(GLANCE)} />
                <Embed ref={handle(glance.id)} socket={glance.pane.socket} passKeys={passKeys} style={{ flex: 1, borderRadius: RADIUS.card - 1 }} />
              </>
            ) : (
              <StubPage tab={glance} radius={RADIUS.card - 1} onPress={() => dispatch({ type: "focusPane", tab: glance.id })} />
            )}
          </GlanceLayer>
        ) : glance.pane?.socket ? (
          <View occlude style={glanceBox(area, at, fill)}>
            <View style={fill} onLayout={place(GLANCE)} />
            <Embed ref={handle(glance.id)} socket={glance.pane.socket} passKeys={passKeys} style={{ flex: 1, borderRadius: RADIUS.card }} />
          </View>
        ) : null
      ) : null}
      {tab?.loading && !own ? <LoadBar progress={tab.progress ?? 0} /> : null}
      {dropHint ? <DropHint /> : null}
      {engineGone ? (
        <Cover>
          <Stopped
            title="Toasti's engine stopped"
            body="Chrome quit unexpectedly. Restart it to bring your tabs back."
            action="Restart"
            onPress={onRestart}
          />
        </Cover>
      ) : tab?.crashed ? (
        <Cover>
          <Stopped
            title={tab.crashed === "oom" ? "This page ran out of memory" : "This page crashed"}
            body={`${showHost(tab.url)} stopped working. Reloading usually brings it back.`}
            action="Reload"
            onPress={onReload}
          />
        </Cover>
      ) : own && !ownInPane ? (
        <Cover>{own}</Cover>
      ) : tab === null ? (
        <Cover>
          <NoTabs />
        </Cover>
      ) : null}
    </View>
  );
}

/** Where a tab dragged over the page goes: beside it, the page area's right half washed in the accent. */
function DropHint(): React.ReactElement {
  const theme = useTheme();
  return (
    <View
      style={{
        position: "absolute",
        top: 0,
        bottom: 0,
        right: 0,
        width: "50%",
        borderRadius: PANE_RADIUS,
        borderWidth: 2,
        borderColor: theme.accentInk,
        backgroundColor: theme.accentWash,
        alignItems: "center",
        justifyContent: "center",
      }}
    >
      <View style={{ paddingVertical: SPACE.xs, paddingHorizontal: SPACE.md, borderRadius: RADIUS.pill, backgroundColor: theme.panel }}>
        <Text style={{ fontSize: TYPE.row, fontWeight: "semibold", color: theme.accentInk }}>Open in split</Text>
      </View>
    </View>
  );
}

/** The Glance's card in the page area (`glanceRect`), or inset by the page's margin before the area is measured. */
function glanceBox(
  area: { width: number; height: number } | null,
  at: (rect: Rect) => object,
  fill: object,
): object {
  return area ? at(glanceRect(area.width, area.height)) : { ...fill, left: SPACE.page, top: SPACE.page, right: SPACE.page, bottom: SPACE.page };
}

function showHost(url: string): string {
  try {
    return new URL(url).host || "The page";
  } catch {
    return "The page";
  }
}

/** Covers the page (Chrome's own frames stay under it). */
function Cover({ children }: { children: React.ReactNode }): React.ReactElement {
  return <View style={{ position: "absolute", top: 0, left: 0, right: 0, bottom: 0 }}>{children}</View>;
}

/** A page that stopped (its renderer, or Chrome): what happened, and the one thing to do. */
function Stopped({
  title,
  body,
  action,
  onPress,
}: {
  title: string;
  body: string;
  action: string;
  onPress?: () => void;
}): React.ReactElement {
  const theme = useTheme();
  return (
    <View
      style={{
        flex: 1,
        borderRadius: 10,
        backgroundColor: theme.panel,
        alignItems: "center",
        justifyContent: "center",
        gap: 8,
        padding: 24,
      }}
    >
      <Text style={{ fontSize: 17, color: theme.ink, fontWeight: "semibold" }}>{title}</Text>
      <View style={{ maxWidth: 380 }}>
        <Text style={{ fontSize: 13, color: theme.mute, textAlign: "center" }}>{body}</Text>
      </View>
      <View
        accessibilityRole="button"
        accessibilityLabel={action}
        onPress={onPress}
        style={{
          marginTop: 10,
          paddingVertical: 7,
          paddingHorizontal: 16,
          borderRadius: 8,
          backgroundColor: theme.accentWash,
          hoverBackgroundColor: theme.field,
        }}
      >
        <Text style={{ fontSize: 13, fontWeight: "semibold", color: theme.accentInk }}>{action}</Text>
      </View>
    </View>
  );
}

/** How far the shown page has loaded: a thin line over the page's top edge, in the accent. */
function LoadBar({ progress }: { progress: number }): React.ReactElement {
  const theme = useTheme();
  // Chrome starts a load at about 0.1; a sliver shows even before that.
  const width = Math.max(0.04, Math.min(1, progress));
  return (
    <View style={{ position: "absolute", top: 0, left: 8, right: 8, height: 2 }}>
      <View style={{ width: `${Math.round(width * 1000) / 10}%`, height: 2, borderRadius: 1, backgroundColor: theme.accent }} />
    </View>
  );
}

function NoTabs(): React.ReactElement {
  const theme = useTheme();
  return (
    <View
      style={{
        flex: 1,
        borderRadius: RADIUS.card,
        backgroundColor: theme.page,
        alignItems: "center",
        justifyContent: "center",
        gap: SPACE.sm,
      }}
    >
      <Text style={{ fontSize: TYPE.sheet, fontFamily: "display", color: theme.ink, fontWeight: "semibold" }}>
        No tabs in this Space
      </Text>
      <Text style={{ fontSize: TYPE.body, color: theme.mute }}>Open one from the sidebar or the command bar.</Text>
    </View>
  );
}

function StubPage({ tab, radius = RADIUS.card, onPress }: { tab: Tab; radius?: number; onPress?: () => void }): React.ReactElement {
  const theme = useTheme();
  const site = new URL(tab.url).host;
  return (
    <View onPress={onPress} style={{ flex: 1, borderRadius: radius, overflow: "hidden", backgroundColor: theme.dark ? "#101317" : "#FFFFFF" }}>
      <View
        style={{
          flexDirection: "row",
          alignItems: "center",
          gap: SPACE.md,
          height: 48,
          paddingHorizontal: SPACE.page,
          borderBottomWidth: 1,
          borderColor: theme.line,
        }}
      >
        <Favicon favicon={tab.favicon} size={24} />
        <Text style={{ fontSize: TYPE.body, fontWeight: "semibold", color: theme.ink }}>{site}</Text>
      </View>
      <View style={{ paddingHorizontal: SPACE.page, paddingVertical: SPACE.xxl, gap: SPACE.md }}>
        <Text style={{ fontSize: TYPE.page, fontFamily: "display", fontWeight: "bold", color: theme.ink }}>{tab.title}</Text>
        <View style={{ height: 200, borderRadius: RADIUS.card, backgroundColor: theme.dark ? "#1B2530" : "#DCE8F4" }} />
        {LINE_WIDTHS.map((width, i) => (
          <View
            // biome-ignore lint/suspicious/noArrayIndexKey: fixed decoration
            key={i}
            style={{ width: `${width}%`, height: 8, borderRadius: 4, backgroundColor: theme.dark ? "#181D23" : "#F6F5F2" }}
          />
        ))}
      </View>
      <View style={{ position: "absolute", right: SPACE.md, bottom: SPACE.md }}>
        <View style={{ paddingVertical: SPACE.xs, paddingHorizontal: SPACE.sm, borderRadius: RADIUS.chip, backgroundColor: theme.accentWash }}>
          <Text style={{ fontSize: TYPE.caption, color: theme.accentInk }}>Prototype: Chromium draws the page here</Text>
        </View>
      </View>
    </View>
  );
}
