/**
 * Where the page goes. With Chrome as the engine it is Chrome's window, an
 * `<Embed>` showing the active tab; without, a stand-in drawn from the tab
 * (its site's color and name, lines for text) that says so.
 */
import { Embed, type EmbedHandle, Text, View } from "@mirinjs/metal";
import { useEffect, useRef, useState } from "react";
import { glanceRect, layoutRects, MAIN, type Rect, type SplitLayout } from "../state/split.ts";
import type { Tab } from "../state/types.ts";
import { RADIUS, SPACE, TYPE, useTheme } from "../theme.ts";
import { Favicon } from "./parts.tsx";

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
  layout = null,
}: {
  /** Where the page and its panes go (`state/split.ts`, `splitOf`); none shows the page alone. */
  layout?: SplitLayout | null;
  /** The page to give the keys to, again each time `n` changes (`BrowserState.paneFocus`). */
  focus?: { tab: string; n: number };
  tab: Tab | null;
  /** One of Toasti's own pages, drawn in the page's place (the tab is `toasti:`, `state/internal.ts`). */
  own?: React.ReactNode;
  pageSocket?: string;
  /**
   * Tabs shown beside the page and over it, each its own Chrome window's embed (`state/panes.ts`).
   * Laid out by `layout`, and a Glance in its card (`glanceRect`); the handles, the Glance's
   * buttons and its scrim are the redesign's to draw.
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
    if (focus) embeds.current.get(focus.tab)?.focus();
  }, [focusN]);
  /** Keeps each embed's handle by its tab, for `focus`. */
  const handle = (id: string | undefined) => (embed: EmbedHandle | null) => {
    if (id === undefined) return;
    if (embed) embeds.current.set(id, embed);
    else embeds.current.delete(id);
  };
  const [area, setArea] = useState<{ width: number; height: number } | null>(null);
  if (pageSocket === undefined) return own ? <>{own}</> : tab === null ? <NoTabs /> : <StubPage tab={tab} />;
  const rects = layout && area ? layoutRects(layout, area.width, area.height, SPACE.sm) : null;
  // The page area's own page first, keyed by its place, so its embed (and Chrome's connection) stays.
  const pages = [
    { page: MAIN, tab: tab?.id, socket: pageSocket },
    ...panes.flatMap((pane) => (pane.pane?.socket ? [{ page: pane.id, tab: pane.id, socket: pane.pane.socket }] : [])),
  ];
  const fill = { position: "absolute", left: 0, top: 0, right: 0, bottom: 0 } as const;
  const at = (rect: Rect) => ({ position: "absolute", left: rect.x, top: rect.y, width: rect.width, height: rect.height }) as const;
  const glanceBox = area ? at(glanceRect(area.width, area.height)) : { ...fill, left: SPACE.page, top: SPACE.page, right: SPACE.page, bottom: SPACE.page };
  // The embed stays while a Space is empty (Chrome still shows a tab), under
  // the empty Space's panel.
  return (
    <View style={{ flex: 1 }}>
      <View style={{ flex: 1 }} onLayout={(bounds) => setArea({ width: bounds.width, height: bounds.height })}>
        {pages.map(({ page, tab: id, socket }) => {
          // Without a layout the page fills the area; a page another one has the whole area over isn't shown.
          const rect = rects ? rects.find((r) => r.page === page) : page === MAIN ? null : undefined;
          if (rect === undefined) return null;
          return (
            <View key={page} style={rect ? at(rect) : fill}>
              <Embed ref={handle(id)} socket={socket} passKeys={passKeys} style={{ flex: 1, borderRadius: RADIUS.card }} />
            </View>
          );
        })}
      </View>
      {glance?.pane?.socket ? (
        <View style={glanceBox}>
          <Embed ref={handle(glance.id)} socket={glance.pane.socket} passKeys={passKeys} style={{ flex: 1, borderRadius: RADIUS.card }} />
        </View>
      ) : null}
      {tab?.loading && !own ? <LoadBar progress={tab.progress ?? 0} /> : null}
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
      ) : own ? (
        <Cover>{own}</Cover>
      ) : tab === null ? (
        <Cover>
          <NoTabs />
        </Cover>
      ) : null}
    </View>
  );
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

function StubPage({ tab }: { tab: Tab }): React.ReactElement {
  const theme = useTheme();
  const site = new URL(tab.url).host;
  return (
    <View style={{ flex: 1, borderRadius: RADIUS.card, overflow: "hidden", backgroundColor: theme.dark ? "#101317" : "#FFFFFF" }}>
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
