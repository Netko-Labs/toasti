/**
 * The new tab page (`toasti:newtab`, the experience canvas's NewTab),
 * drawn by Metal in the page area: the search box (it is the command bar:
 * pressing it, or typing, opens the bar over the page), Tostada peeking over
 * it (never with Classic), the sites you use and what you closed or left in
 * another Space. No feed, no ads; nothing here is fetched. It fits the
 * page, not the window: its widths are maxima (24 px in from each side),
 * the sites wrap to two rows of three and the lists stack when the page is
 * narrow, the top gap shrinks on a short page, and the page scrolls.
 */
import { Image, ScrollView, Text, View } from "@mirinjs/metal";
import { assets } from "../paths.ts";
import { resolve } from "node:path";
import { type Platform, shortcutLabel } from "../platform.ts";
import { newTabLists, newTabSites, SITES } from "../state/newtab.ts";
import type { Action, BrowserState } from "../state/types.ts";
import { RADIUS, SPACE, TYPE, useTheme } from "../theme.ts";
import { Icon } from "./icons.tsx";
import { Favicon } from "./parts.tsx";
import { type Size, useSize } from "./size.ts";

const ASSETS = resolve(assets, "pages");
export const TOSTADA_PEEK = resolve(ASSETS, "tostada-peek.svg");

/** The search box's and the sites' widest, and the lists'. */
const SEARCH = 600;
const LISTS = 720;
/** Under these widths the sites wrap to two rows and the lists stack. */
const WRAP_SITES = 480;
const STACK_LISTS = 560;
/** A page shorter than this starts its content 96 px down, not 150 or 200. */
const SHORT = 640;
const SITE_TILE = 60;
/** Tostada's place over the search box, from its right end. */
const PEEK_RIGHT = 58;

/** The new tab page's layout on a page this size: its widths, the sites' columns, whether the lists stack, and the top gap. */
export function newTabFit(
  page: Size,
  mascot: boolean,
): { search: number; lists: number; columns: number; stacked: boolean; top: number } {
  const search = Math.max(0, Math.min(SEARCH, page.width - 2 * SPACE.xl));
  const capacity = Math.max(1, Math.floor((search + SPACE.lg) / (SITE_TILE + SPACE.lg)));
  const lists = Math.max(0, Math.min(LISTS, page.width - 2 * SPACE.xl));
  return {
    search,
    lists,
    columns: Math.min(capacity, search < WRAP_SITES ? SITES / 2 : SITES),
    stacked: lists < STACK_LISTS,
    top: page.height < SHORT ? 96 : mascot ? 200 : 150,
  };
}

/** The page's own look, from the canvas: raised white tiles in Light, graphite in Dark. */
type Shadow = `${number} ${number} ${number} ${number} #${string}`;

function pageLook(dark: boolean): { raised: string; chip: string; dash: string; field: Shadow; ring: string; tile: Shadow } {
  return dark
    ? {
        raised: "#2C2C2E",
        chip: "#3A3A3C",
        dash: "#FFFFFF38",
        field: "0 10 30 0 #00000059",
        ring: "#FFFFFF1A",
        tile: "0 0 0 1 #FFFFFF1A",
      }
    : {
        raised: "#FFFFFF",
        chip: "#F4EEE5",
        dash: "#2A1E1747",
        field: "0 10 30 0 #2566AD1F",
        ring: "#2A1E1714",
        tile: "0 2 8 0 #2A1E1714",
      };
}

export function NewTabPage({
  state,
  dispatch,
  platform,
}: {
  state: BrowserState;
  dispatch: (action: Action) => void;
  platform: Platform;
}): React.ReactElement {
  const theme = useTheme();
  const look = pageLook(theme.dark);
  const sites = newTabSites(state);
  const lists = newTabLists(state, Date.now());
  const fresh = sites.length === 0 && lists.length === 0;
  const mascot = !state.prefs.classic && !state.welcome;
  const [page, onLayout] = useSize();
  const compact = fresh && page.height < 420;
  const { search, lists: listWidth, columns, stacked, top } = newTabFit(page, mascot);
  return (
    <View onLayout={onLayout} style={{ flex: 1, borderRadius: RADIUS.card, overflow: "hidden", backgroundColor: theme.page }}>
      <View style={{ position: "absolute", top: 0, left: 0, right: 0, bottom: 0 }}>
        <Image
          source={resolve(ASSETS, theme.dark ? "newtab-dark.svg" : "newtab-light.svg")}
          resizeMode="cover"
          style={{ flex: 1, borderRadius: RADIUS.card }}
        />
      </View>
      <ScrollView style={{ flex: 1 }}>
        <View style={{ alignItems: "center", paddingTop: top, paddingBottom: compact ? SPACE.lg : SPACE.page, gap: compact ? SPACE.lg : SPACE.page, paddingHorizontal: SPACE.xl }}>
          <View style={{ width: search }}>
            {mascot ? (
              <View style={{ position: "absolute", right: Math.max(0, Math.min(PEEK_RIGHT, (search - 150) / 2)), top: -84 }}>
                <Image source={TOSTADA_PEEK} style={{ width: 150, height: 90 }} />
              </View>
            ) : null}
            <View
              accessibilityRole="button"
              accessibilityLabel="Search, go somewhere, or do something. Opens the command bar"
              onPress={() => dispatch({ type: "openCommand", newTab: true })}
              style={{
                height: 56,
                flexDirection: "row",
                alignItems: "center",
                gap: SPACE.md,
                paddingLeft: SPACE.lg,
                paddingRight: SPACE.md,
                borderRadius: RADIUS.sheet,
                backgroundColor: look.raised,
                borderWidth: 1,
                borderColor: look.ring,
                shadow: look.field,
              }}
            >
              <Icon name="search" size={18} color={theme.mute} />
              <View style={{ flex: 1 }}>
                <Text numberOfLines={1} style={{ fontSize: TYPE.reading, color: theme.mute }}>
                  {search < 300 ? "Search" : search < 480 ? "Search or enter an address" : "Search, go somewhere, or do something"}
                </Text>
              </View>
              {search >= 230 ? <View style={{ paddingVertical: SPACE.xs, paddingHorizontal: SPACE.sm, borderRadius: RADIUS.control, backgroundColor: look.chip }}>
                <Text style={{ fontSize: TYPE.caption, fontWeight: "semibold", color: theme.ink }}>{shortcutLabel(platform, "L")}</Text>
              </View> : null}
            </View>
          </View>
          {fresh ? (
            <Fresh width={search} columns={compact ? 0 : columns} dash={look.dash} raised={look.raised} tile={look.tile} platform={platform} dispatch={dispatch} />
          ) : (
            <>
              {sites.length > 0 ? (
                <Grid width={search} columns={columns} count={SITES}>
                  {(i) => {
                    const site = sites[i];
                    if (!site) return null;
                    return (
                      <View
                        accessibilityRole="button"
                        accessibilityLabel={`Open ${site.name}`}
                        onPress={() => dispatch(site.action)}
                        style={{ alignItems: "center", gap: SPACE.sm, borderRadius: RADIUS.card, hoverBackgroundColor: theme.fieldHover, paddingVertical: SPACE.xs }}
                      >
                        <View
                          style={{
                            width: 60,
                            height: 60,
                            flexShrink: 0,
                            borderRadius: 17,
                            backgroundColor: look.raised,
                            shadow: look.tile,
                            alignItems: "center",
                            justifyContent: "center",
                          }}
                        >
                          <Favicon favicon={site.favicon} size={28} />
                        </View>
                        <Text numberOfLines={1} style={{ fontSize: TYPE.caption, color: theme.ink, textAlign: "center" }}>
                          {site.name}
                        </Text>
                      </View>
                    );
                  }}
                </Grid>
              ) : null}
              {lists.length > 0 ? (
                <View style={{ width: listWidth, flexDirection: stacked ? "column" : "row", gap: SPACE.lg }}>
                  {lists.map((list) => (
                    <View
                      key={list.id}
                      style={{
                        flex: stacked ? undefined : 1,
                        padding: SPACE.md,
                        borderRadius: RADIUS.sheet,
                        backgroundColor: look.raised,
                        borderWidth: 1,
                        borderColor: look.ring,
                      }}
                    >
                      <View style={{ paddingHorizontal: SPACE.sm, paddingBottom: SPACE.sm }}>
                        <Text style={{ fontSize: TYPE.row, fontWeight: "semibold", color: theme.mute }}>{list.title}</Text>
                      </View>
                      {list.rows.map((row) => (
                        <View
                          key={row.id}
                          accessibilityRole="button"
                          accessibilityLabel={row.title}
                          onPress={() => dispatch(row.action)}
                          style={{
                            flexDirection: "row",
                            alignItems: "center",
                            gap: SPACE.sm,
                            height: 36,
                            paddingHorizontal: SPACE.sm,
                            borderRadius: RADIUS.control,
                            hoverBackgroundColor: theme.fieldHover,
                          }}
                        >
                          <Favicon favicon={row.favicon} size={16} />
                          <View style={{ flex: 1 }}>
                            <Text numberOfLines={1} style={{ fontSize: TYPE.row, color: theme.ink }}>
                              {row.title}
                            </Text>
                          </View>
                          <Text style={{ fontSize: TYPE.caption, color: theme.mute }}>{row.when}</Text>
                        </View>
                      ))}
                      <View
                        accessibilityRole="button"
                        accessibilityLabel={list.more.label}
                        onPress={() => dispatch(list.more.action)}
                        style={{ paddingTop: SPACE.sm, paddingHorizontal: SPACE.sm }}
                      >
                        <Text style={{ fontSize: TYPE.row, fontWeight: "semibold", color: theme.accentInk }}>{list.more.label}</Text>
                      </View>
                    </View>
                  ))}
                </View>
              ) : null}
            </>
          )}
        </View>
      </ScrollView>
    </View>
  );
}

/** `count` places in rows of `columns`, each place an equal share of `width` (empty places keep the columns). */
function Grid({
  width,
  columns,
  count,
  children,
}: {
  width: number;
  columns: number;
  count: number;
  children: (index: number) => React.ReactNode;
}): React.ReactElement {
  const rows = Math.ceil(count / columns);
  return (
    <View style={{ width, gap: SPACE.md }}>
      {Array.from({ length: rows }, (_, row) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: the rows are fixed
        <View key={row} style={{ flexDirection: "row", gap: SPACE.lg }}>
          {Array.from({ length: columns }, (_, column) => {
            const index = row * columns + column;
            return (
              // biome-ignore lint/suspicious/noArrayIndexKey: fixed places
              <View key={index} style={{ flex: 1 }}>
                {index < count ? children(index) : null}
              </View>
            );
          })}
        </View>
      ))}
    </View>
  );
}

/** Nothing yet: empty places, and what will fill them. */
function Fresh({
  width,
  columns,
  dash,
  raised,
  tile,
  platform,
  dispatch,
}: {
  width: number;
  columns: number;
  dash: string;
  raised: string;
  tile: Shadow;
  platform: Platform;
  dispatch: (action: Action) => void;
}): React.ReactElement {
  const theme = useTheme();
  return (
    <View style={{ width, alignItems: "center", gap: SPACE.md }}>
      {columns > 0 ? (
        <Grid width={width} columns={columns} count={columns}>
          {() => (
            <View style={{ alignItems: "center" }}>
              <View style={{ width: SITE_TILE, height: SITE_TILE, flexShrink: 0, borderRadius: 17, borderWidth: 1.5, borderColor: dash }} />
            </View>
          )}
        </Grid>
      ) : null}
      <View style={{ maxWidth: 440 }}>
        <Text style={{ fontSize: TYPE.body, color: theme.mute, textAlign: "center" }}>
          {width < 300 ? "Sites you open often will appear here." : "Sites you open often will settle in here by themselves. Nothing is pre-placed, sponsored or sent anywhere."}
        </Text>
      </View>
      <View
        accessibilityRole="button"
        accessibilityLabel="Settings"
        onPress={() => dispatch({ type: "openPage", page: "settings" })}
        style={{
          height: 36,
          paddingHorizontal: SPACE.md,
          borderRadius: RADIUS.control,
          backgroundColor: raised,
          shadow: tile,
          justifyContent: "center",
          hoverBackgroundColor: theme.fieldHover,
        }}
      >
        <Text style={{ fontSize: TYPE.row, fontWeight: "semibold", color: theme.ink }}>{`Settings ${shortcutLabel(platform, ",")}`}</Text>
      </View>
    </View>
  );
}
