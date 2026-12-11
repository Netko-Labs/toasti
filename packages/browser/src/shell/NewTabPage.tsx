/**
 * The new tab page (`toasti:newtab`, the experience canvas's NewTab),
 * drawn by Metal in the page area: the search box (it is the command bar:
 * pressing it, or typing, opens the bar over the page), Tostada peeking over
 * it (never with Classic), the sites you use and what you closed or left in
 * another Space. No feed, no ads; nothing here is fetched.
 */
import { Image, Text, View } from "@mirinjs/metal";
import { resolve } from "node:path";
import { type Platform, shortcutLabel } from "../platform.ts";
import { newTabLists, newTabSites, SITES } from "../state/newtab.ts";
import type { Action, BrowserState } from "../state/types.ts";
import { RADIUS, SPACE, TYPE, useTheme } from "../theme.ts";
import { Icon } from "./icons.tsx";
import { Favicon } from "./parts.tsx";

const ASSETS = resolve(import.meta.dir, "../../assets/pages");
export const TOSTADA_PEEK = resolve(ASSETS, "tostada-peek.svg");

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
  const mascot = !state.prefs.classic;
  return (
    <View style={{ flex: 1, borderRadius: RADIUS.card, overflow: "hidden", backgroundColor: theme.page }}>
      <View style={{ position: "absolute", top: 0, left: 0, right: 0, bottom: 0 }}>
        <Image
          source={resolve(ASSETS, theme.dark ? "newtab-dark.svg" : "newtab-light.svg")}
          resizeMode="cover"
          style={{ flex: 1 }}
        />
      </View>
      <View style={{ flex: 1, alignItems: "center", paddingTop: mascot ? 200 : 150, gap: SPACE.page, paddingHorizontal: SPACE.xl }}>
        <View style={{ width: 600 }}>
          {mascot ? (
            <View style={{ position: "absolute", left: 392, top: -84 }}>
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
              <Text style={{ fontSize: TYPE.reading, color: theme.mute }}>Search, go somewhere, or do something</Text>
            </View>
            <View style={{ paddingVertical: SPACE.xs, paddingHorizontal: SPACE.sm, borderRadius: RADIUS.control, backgroundColor: look.chip }}>
              <Text style={{ fontSize: TYPE.caption, fontWeight: "semibold", color: theme.ink }}>{shortcutLabel(platform, "L")}</Text>
            </View>
          </View>
        </View>
        {fresh ? (
          <Fresh dash={look.dash} raised={look.raised} tile={look.tile} platform={platform} dispatch={dispatch} />
        ) : (
          <>
            {sites.length > 0 ? (
              <View style={{ width: 600, flexDirection: "row", gap: SPACE.lg }}>
                {sites.map((site) => (
                  <View
                    key={site.id}
                    accessibilityRole="button"
                    accessibilityLabel={`Open ${site.name}`}
                    onPress={() => dispatch(site.action)}
                    style={{ flex: 1, alignItems: "center", gap: SPACE.sm, borderRadius: RADIUS.card, hoverBackgroundColor: theme.fieldHover, paddingVertical: SPACE.xs }}
                  >
                    <View
                      style={{
                        width: 60,
                        height: 60,
                        borderRadius: 17,
                        backgroundColor: look.raised,
                        shadow: look.tile,
                        alignItems: "center",
                        justifyContent: "center",
                      }}
                    >
                      <Favicon favicon={site.favicon} size={28} />
                    </View>
                    <Text numberOfLines={1} style={{ fontSize: TYPE.caption, color: theme.ink }}>
                      {site.name}
                    </Text>
                  </View>
                ))}
                {Array.from({ length: SITES - sites.length }, (_, i) => (
                  // biome-ignore lint/suspicious/noArrayIndexKey: empty places keep the grid's columns
                  <View key={`empty-${i}`} style={{ flex: 1 }} />
                ))}
              </View>
            ) : null}
            {lists.length > 0 ? (
              <View style={{ width: 720, flexDirection: "row", gap: SPACE.lg }}>
                {lists.map((list) => (
                  <View
                    key={list.id}
                    style={{ flex: 1, padding: SPACE.md, borderRadius: RADIUS.sheet, backgroundColor: look.raised, borderWidth: 1, borderColor: look.ring }}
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
    </View>
  );
}

/** Nothing yet: empty places, and what will fill them. */
function Fresh({
  dash,
  raised,
  tile,
  platform,
  dispatch,
}: {
  dash: string;
  raised: string;
  tile: Shadow;
  platform: Platform;
  dispatch: (action: Action) => void;
}): React.ReactElement {
  const theme = useTheme();
  return (
    <View style={{ width: 600, alignItems: "center", gap: SPACE.md }}>
      <View style={{ flexDirection: "row", gap: SPACE.lg, alignSelf: "stretch" }}>
        {Array.from({ length: SITES }, (_, i) => (
          // biome-ignore lint/suspicious/noArrayIndexKey: fixed empty places
          <View key={i} style={{ flex: 1, alignItems: "center" }}>
            <View style={{ width: 60, height: 60, borderRadius: 17, borderWidth: 1.5, borderColor: dash }} />
          </View>
        ))}
      </View>
      <View style={{ maxWidth: 440 }}>
        <Text style={{ fontSize: TYPE.body, color: theme.mute, textAlign: "center" }}>
          Sites you open often will settle in here by themselves. Nothing is pre-placed, sponsored or sent anywhere.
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
