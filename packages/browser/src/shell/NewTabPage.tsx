/**
 * The new tab page (`toasti:newtab`, the high-fidelity canvas's NewTab and
 * NewTabLight), drawn by Metal in the page area: Tostada sitting by the
 * greeting and the date (never with Classic), the search box (it is the
 * command bar: pressing it, or typing, opens the bar over the page), your
 * Favorites and the sites you use as round plates, then Recently closed and
 * From your other Spaces in cards, and Customize at the bottom right, which
 * opens Settings. No feed, no ads; nothing here is fetched. It fits the
 * page, not the window: the column is 680 px at most (24 px in from each
 * side), the plates wrap to two rows of four and the lists stack when the
 * page is narrow, the top gap shrinks on a short page, and the page scrolls.
 */
import { Image, ScrollView, Text, View } from "@mirinjs/metal";
import { resolve } from "node:path";
import { assets } from "../paths.ts";
import { type Platform, shortcutLabel } from "../platform.ts";
import { newTabLists, newTabSites, SITES } from "../state/newtab.ts";
import type { Action, BrowserState } from "../state/types.ts";
import { RADIUS, SPACE, TYPE, useTheme } from "../theme.ts";
import { Icon } from "./icons.tsx";
import { Favicon, Keycaps, SpaceMark } from "./parts.tsx";
import { type Size, useSize } from "./size.ts";

const ASSETS = resolve(assets, "pages");
export const TOSTADA_PEEK = resolve(ASSETS, "tostada-peek.svg");
export const TOSTADA_SIT = resolve(ASSETS, "tostada-sit.svg");

/** The column's widest (the board's 680). */
const COLUMN = 680;
const MASCOT_SIZE = 76;
const GREETING_GAP = 18;
/** Under this width the plates wrap to two rows of four and the lists stack. */
const NARROW = 560;
/** A page shorter than this starts its content 56 px down, not 104. */
const SHORT = 640;

/** The new tab page's layout on a page this size: the column's width, the plates' columns, whether the lists stack, and the top gap. */
export function newTabFit(page: Size): { column: number; columns: number; stacked: boolean; top: number } {
  const column = Math.max(0, Math.min(COLUMN, page.width - 2 * SPACE.xl));
  const capacity = Math.max(1, Math.floor((column + SPACE.sm) / (PLACE + SPACE.sm)));
  const columns = Math.min(capacity, column < NARROW ? SITES / 2 : SITES);
  return { column, columns, stacked: column < NARROW, top: page.height < SHORT ? 56 : 104 };
}

/** Leave eight em for "Good afternoon" after Tostada and the gap. */
export function greetingSize(column: number, mascot: boolean, mac: boolean): number {
  if (!mac) return column < 300 ? 22 : 40;
  const room = column - (mascot ? MASCOT_SIZE + GREETING_GAP : 0);
  return Math.max(22, Math.min(36, Math.floor(room / 8)));
}

/** "Good morning" before noon, "Good afternoon" until six, then "Good evening". */
export function greeting(now: Date): string {
  const hour = now.getHours();
  if (hour >= 5 && hour < 12) return "Good morning";
  if (hour >= 12 && hour < 18) return "Good afternoon";
  return "Good evening";
}

/** "Monday 14 December". */
export const longDate = (now: Date): string => now.toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long" });

/** The sites' round plates (the NewTab board), and the place each takes with its name. */
const SITE = 58;
const PLACE = 68;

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
  const sites = newTabSites(state);
  const now = new Date();
  const lists = newTabLists(state, now.getTime());
  const fresh = sites.length === 0 && lists.length === 0;
  const [page, onLayout] = useSize();
  const { column, columns, stacked, top } = newTabFit(page);
  const mac = platform === "mac";
  const mascot = !state.prefs.classic && !state.welcome && column >= 360;
  const titleSize = greetingSize(column, mascot, mac);
  return (
    <View onLayout={onLayout} style={{ flex: 1, borderRadius: RADIUS.card, overflow: "hidden", backgroundColor: theme.page }}>
      <ScrollView style={{ flex: 1 }}>
        <View style={{ alignItems: "center", paddingTop: top, paddingBottom: SPACE.md, paddingHorizontal: SPACE.xl }}>
          <View style={{ width: column }}>
            <View style={{ flexDirection: "row", alignItems: "center", gap: GREETING_GAP, marginBottom: 28 }}>
              {mascot ? <Image source={TOSTADA_SIT} style={{ width: MASCOT_SIZE, height: MASCOT_SIZE }} /> : null}
              <View style={{ flexShrink: 1, gap: 2 }}>
                <Text
                  numberOfLines={1}
                  style={{
                    fontFamily: "display",
                    fontSize: titleSize,
                    lineHeight: mac ? Math.round(titleSize * 1.2) : undefined,
                    fontWeight: "semibold",
                    color: theme.ink,
                  }}
                >
                  {greeting(now)}
                </Text>
                <Text style={{ fontSize: TYPE.body, fontWeight: "medium", color: theme.mute }}>{longDate(now)}</Text>
              </View>
            </View>
            <View
              accessibilityRole="button"
              accessibilityLabel="Search or enter an address. Opens the command bar"
              onPress={() => dispatch({ type: "openCommand", newTab: true })}
              style={{
                height: 52,
                flexDirection: "row",
                alignItems: "center",
                gap: SPACE.md,
                paddingLeft: 20,
                paddingRight: 14,
                borderRadius: 26,
                backgroundColor: theme.pageField,
                borderWidth: 1,
                borderColor: theme.pageLine,
                hoverBackgroundColor: theme.pageHover,
              }}
            >
              <Icon name="search" size={20} color={theme.mute} />
              <View style={{ flex: 1 }}>
                <Text numberOfLines={1} style={{ fontSize: TYPE.reading, fontWeight: mac ? "normal" : "medium", color: theme.mute }}>
                  {column < 290 ? "Search" : "Search or enter an address"}
                </Text>
              </View>
              {column >= 260 ? <Keycaps label={shortcutLabel(platform, "L")} mac={mac} /> : null}
            </View>
            {fresh ? (
              <Fresh width={column} columns={columns} mac={mac} />
            ) : (
              <>
                {sites.length > 0 ? (
                  <View style={{ marginTop: 28, marginBottom: 30 }}>
                    <Grid width={column} columns={columns} count={SITES}>
                      {(i) => {
                        const site = sites[i];
                        if (!site) return null;
                        return (
                          <View
                            accessibilityRole="button"
                            accessibilityLabel={`Open ${site.name}`}
                            onPress={() => dispatch(site.action)}
                            style={{ width: PLACE, alignItems: "center", gap: SPACE.sm }}
                          >
                            <View
                              style={{
                                width: SITE,
                                height: SITE,
                                flexShrink: 0,
                                borderRadius: SITE / 2,
                                backgroundColor: theme.card,
                                borderWidth: 1,
                                borderColor: theme.pageLine,
                                hoverBackgroundColor: theme.pageHover,
                                alignItems: "center",
                                justifyContent: "center",
                              }}
                            >
                              <Favicon favicon={site.favicon} size={28} />
                            </View>
                            <Text numberOfLines={1} style={{ fontSize: TYPE.caption, fontWeight: "medium", color: theme.mute, textAlign: "center" }}>
                              {site.name.split(" ")[0]}
                            </Text>
                          </View>
                        );
                      }}
                    </Grid>
                  </View>
                ) : (
                  <View style={{ height: 30 }} />
                )}
                {lists.length > 0 ? (
                  <View style={{ flexDirection: stacked ? "column" : "row", alignItems: "flex-start", gap: SPACE.lg }}>
                    {lists.map((list) => (
                      <View key={list.id} style={{ flex: stacked ? undefined : 1, alignSelf: "stretch" }}>
                        <View style={{ paddingHorizontal: SPACE.xs, paddingBottom: SPACE.sm }}>
                          <Text style={{ fontSize: TYPE.caption, fontWeight: "semibold", color: theme.mute }}>{list.title}</Text>
                        </View>
                        <View style={{ paddingVertical: SPACE.xs, borderRadius: RADIUS.card, backgroundColor: theme.card, borderWidth: 1, borderColor: theme.pageLine }}>
                          {list.rows.map((row) => (
                            <View
                              key={row.id}
                              accessibilityRole="button"
                              accessibilityLabel={row.title}
                              onPress={() => dispatch(row.action)}
                              style={{ flexDirection: "row", alignItems: "center", gap: SPACE.md, height: 44, paddingHorizontal: 14, hoverBackgroundColor: theme.pageHover }}
                            >
                              <Favicon favicon={row.favicon} size={20} />
                              <View style={{ flex: 1 }}>
                                <Text numberOfLines={1} style={{ fontSize: TYPE.body, fontWeight: "medium", color: theme.ink }}>
                                  {row.title}
                                </Text>
                              </View>
                              {row.space ? <SpaceMark space={row.space} size={14} /> : null}
                              <Text style={{ fontSize: TYPE.caption, fontWeight: "medium", color: theme.mute }}>{row.when}</Text>
                            </View>
                          ))}
                          {list.more ? (
                            <View
                              accessibilityRole="button"
                              accessibilityLabel={list.more.label}
                              onPress={() => (list.more ? dispatch(list.more.action) : undefined)}
                              style={{ height: 40, justifyContent: "center", paddingHorizontal: 14 }}
                            >
                              <Text style={{ fontSize: TYPE.row, fontWeight: "semibold", color: theme.accentInk }}>{list.more.label}</Text>
                            </View>
                          ) : null}
                        </View>
                      </View>
                    ))}
                  </View>
                ) : null}
              </>
            )}
          </View>
        </View>
      </ScrollView>
      {/* Keep the footer outside the scroll area so it never covers a site or list row. */}
      <View style={{ alignItems: "flex-end", paddingRight: 20, paddingBottom: 18, paddingTop: SPACE.sm }}>
        <View
          accessibilityRole="button"
          accessibilityLabel="Customize: opens Settings"
          onPress={() => dispatch({ type: "openPage", page: "settings" })}
          style={{
            flexDirection: "row",
            alignItems: "center",
            gap: 7,
            height: 32,
            paddingHorizontal: SPACE.md,
            borderRadius: 16,
            backgroundColor: theme.card,
            hoverBackgroundColor: theme.pageHover,
          }}
        >
          <Icon name="sliders-horizontal" size={15} color={theme.mute} />
          <Text style={{ fontSize: TYPE.row, fontWeight: "semibold", color: theme.mute }}>Customize</Text>
        </View>
      </View>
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
        <View key={row} style={{ flexDirection: "row", gap: SPACE.sm }}>
          {Array.from({ length: columns }, (_, column) => {
            const index = row * columns + column;
            return (
              // biome-ignore lint/suspicious/noArrayIndexKey: fixed places
              <View key={index} style={{ flex: 1, alignItems: "center" }}>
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
function Fresh({ width, columns, mac }: { width: number; columns: number; mac: boolean }): React.ReactElement {
  const theme = useTheme();
  return (
    <View style={{ width, alignItems: "center", gap: SPACE.md, marginTop: 28 }}>
      <Grid width={width} columns={columns} count={SITES}>
        {() => <View style={{ width: SITE, height: SITE, flexShrink: 0, borderRadius: SITE / 2, borderWidth: 1.5, borderColor: theme.popLine }} />}
      </Grid>
      <View style={{ maxWidth: mac ? 360 : 440 }}>
        <Text style={{ fontSize: mac ? TYPE.row : TYPE.body, color: theme.mute, textAlign: "center" }}>
          Sites you open often will settle in here by themselves. Nothing is pre-placed, sponsored or sent anywhere.
        </Text>
      </View>
    </View>
  );
}
