/**
 * The menu over a page on a TV (`state/tv-menu.ts`): the page's name and site, and a bar of round
 * buttons at the bottom of the screen, the ring on one. The page stays in sight behind a scrim.
 */
import { Text, View } from "@mirinjs/metal";
import { internalPage, internalTitle } from "../../state/internal.ts";
import { activeTab } from "../../state/reduce.ts";
import { tvMenu, type TvMenuRow } from "../../state/tv-menu.ts";
import { hostOf } from "../../state/tv-start.ts";
import type { BrowserState } from "../../state/types.ts";
import { RADIUS, SHADOW, useTheme } from "../../theme.ts";
import { TV_MENU_SIZE, TV_RING_ROOM, TV_SAFE, TV_SPACE, TV_TYPE } from "../../theme-tv.ts";
import { Icon } from "../icons.tsx";
import { Favicon } from "../parts.tsx";
import { Ringed, TvHint } from "./parts.tsx";
import { usePt } from "./scale.tsx";

export const MENU_HINT = "Swipe to move · Press to choose · Back closes";

/** What the menu says of the page: its name, and its site with the size it shows at. */
export function menuTitle(state: BrowserState): { title: string; detail: string } | null {
  const tab = activeTab(state);
  if (!tab) return null;
  const page = internalPage(tab.url);
  if (page) return { title: internalTitle(page), detail: "Toasti" };
  const host = hostOf(tab.url) ?? tab.url;
  return { title: tab.name ?? tab.title, detail: `${host} · ${tab.zoom ?? 100} %` };
}

export function TvMenu({ state, at, onPick }: { state: BrowserState; at: number; onPick: (at: number) => void }): React.ReactElement {
  const theme = useTheme();
  const pt = usePt();
  const rows = tvMenu(state);
  const shown = Math.max(0, Math.min(at, rows.length - 1));
  const page = menuTitle(state);
  const tab = activeTab(state);
  return (
    <View occlude style={{ position: "absolute", top: 0, left: 0, right: 0, bottom: 0, backgroundColor: theme.scrim, alignItems: "center", justifyContent: "flex-end", paddingBottom: pt(TV_SAFE.y) }}>
      <View
        accessibilityRole="menu"
        accessibilityLabel="Page menu"
        style={{
          alignItems: "center",
          paddingTop: pt(TV_SPACE.lg),
          paddingBottom: pt(TV_SPACE.md),
          paddingHorizontal: pt(TV_MENU_SIZE.bar),
          borderRadius: pt(RADIUS.sheet),
          backgroundColor: theme.panel,
          borderWidth: 1,
          borderColor: theme.popLine,
          shadow: SHADOW.sheet,
        }}
      >
        {page ? (
          <View style={{ flexDirection: "row", alignItems: "center", gap: pt(TV_SPACE.sm), paddingBottom: pt(TV_SPACE.md), maxWidth: pt(rows.length * TV_MENU_SIZE.cell) }}>
            {tab && internalPage(tab.url) === null ? <Favicon {...(tab.favicon ? { favicon: tab.favicon } : {})} size={pt(TV_MENU_SIZE.mark)} /> : null}
            <View style={{ flexShrink: 1 }}>
              <Text numberOfLines={1} style={{ fontSize: pt(TV_TYPE.body), fontWeight: "semibold", color: theme.ink }}>
                {page.title}
              </Text>
            </View>
            <View style={{ flexShrink: 0 }}>
              <Text numberOfLines={1} style={{ fontSize: pt(TV_TYPE.label), fontWeight: "medium", color: theme.mute }}>
                {page.detail}
              </Text>
            </View>
          </View>
        ) : null}
        <View style={{ flexDirection: "row" }}>
          {rows.map((row, index) => (
            <MenuButton key={row.id} row={row} on={index === shown} onPress={() => onPick(index)} />
          ))}
        </View>
        <TvHint text={MENU_HINT} />
      </View>
    </View>
  );
}

function MenuButton({ row, on, onPress }: { row: TvMenuRow; on: boolean; onPress: () => void }): React.ReactElement {
  const theme = useTheme();
  const pt = usePt();
  const button = pt(TV_MENU_SIZE.button);
  const ink = row.off ? theme.off : row.on ? theme.accentInk : theme.ink;
  return (
    <View style={{ width: pt(TV_MENU_SIZE.cell), flexShrink: 0, alignItems: "center", gap: pt(TV_SPACE.xs - TV_RING_ROOM / 2) }}>
      <Ringed on={on} label={row.label} onPress={onPress}>
        <View
          style={{
            width: button,
            height: button,
            flexShrink: 0,
            borderRadius: RADIUS.pill,
            alignItems: "center",
            justifyContent: "center",
            backgroundColor: on ? theme.panelHover : theme.inset,
          }}
        >
          <Icon name={row.icon} size={pt(TV_MENU_SIZE.icon)} color={ink} weight={row.on ? "fill" : "regular"} />
        </View>
      </Ringed>
      {/* A one-line text is as wide as its box (mirin): the cell's width, its words centred under the button. */}
      <Text numberOfLines={1} style={{ fontSize: pt(TV_TYPE.hint), fontWeight: on ? "semibold" : "medium", color: row.off ? theme.mute : on ? theme.ink : theme.ink2, textAlign: "center" }}>
        {row.label}
      </Text>
    </View>
  );
}
