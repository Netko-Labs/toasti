/**
 * About Toasti (`toasti:about`), one of Toasti's own pages, as the canvas's
 * About board: Tostada sitting (never with Classic), the name, the version
 * and Chromium's, the updates of a released copy, and what Toasti ships under
 * which licence (the licences open in place). Only what is real: no release
 * notes or bug tracker to link to yet.
 */
import { Image, ScrollView, Text, View } from "@mirinjs/metal";
import { useState } from "react";
import { LICENCES } from "../state/settings-page.ts";
import type { Action, BrowserState } from "../state/types.ts";
import { RADIUS, SPACE, TYPE, useTheme } from "../theme.ts";
import { installedRelease } from "../updates/channel.ts";
import { VERSION } from "../version.ts";
import { Icon, type IconName } from "./icons.tsx";
import { TOSTADA_SIT } from "./NewTabPage.tsx";
import { UpdateCard } from "./UpdateCard.tsx";

/** "Version 0.1.0-alpha (12) · Chromium 158.0.8127.107", the release number for a released copy. */
export const versionLine = (chromium: string, release: number | null = null): string =>
  `Version ${VERSION}${release === null ? "" : ` (${release})`} · Chromium ${chromium}`;

const RELEASE = installedRelease();

export function AboutPage({
  state,
  dispatch,
  chromium,
}: {
  state: BrowserState;
  dispatch: (action: Action) => void;
  chromium: string;
}): React.ReactElement {
  const theme = useTheme();
  const [licences, setLicences] = useState(false);
  return (
    <View style={{ flex: 1, borderRadius: RADIUS.card, overflow: "hidden", backgroundColor: theme.page }}>
      <ScrollView style={{ flex: 1 }}>
        <View style={{ alignItems: "center", paddingTop: 56, paddingBottom: SPACE.page, paddingHorizontal: SPACE.xl }}>
          {state.prefs.classic ? null : <Image source={TOSTADA_SIT} style={{ width: 128, height: 128 }} />}
          <View style={{ marginTop: SPACE.sm }}>
            <Text style={{ fontSize: 56, fontFamily: "display", fontWeight: "bold", color: theme.ink }}>Toasti</Text>
          </View>
          <View style={{ marginTop: 10 }}>
            <Text style={{ fontSize: TYPE.body, fontWeight: "medium", color: theme.mute }}>{versionLine(chromium, RELEASE)}</Text>
          </View>
          <View style={{ width: "100%", maxWidth: 520, gap: SPACE.md, marginTop: 28 }}>
            <UpdateCard />
            <View style={{ borderRadius: RADIUS.card, borderWidth: 1, borderColor: theme.pageLine, backgroundColor: theme.card, overflow: "hidden" }}>
              <LinkRow icon="book" name="Licences" trail={licences ? "chevronDown" : "chevronRight"} first onPress={() => setLicences(!licences)} />
              {licences
                ? LICENCES.map((item) => (
                    <View key={item.name} style={{ paddingVertical: 10, paddingLeft: 46, paddingRight: SPACE.lg, borderTopWidth: 1, borderColor: theme.pageLine, gap: 1 }}>
                      <Text style={{ fontSize: TYPE.row, fontWeight: "medium", color: theme.ink }}>{item.name}</Text>
                      <Text style={{ fontSize: TYPE.caption, fontWeight: "medium", color: theme.mute }}>{item.licence}</Text>
                    </View>
                  ))
                : null}
              <LinkRow icon="gear-six" name="Settings" trail="chevronRight" onPress={() => dispatch({ type: "openPage", page: "settings" })} />
            </View>
            <View style={{ alignItems: "center", marginTop: 6 }}>
              <Text style={{ fontSize: TYPE.caption, fontWeight: "medium", color: theme.mute }}>MIT licence · Made by Netko Labs</Text>
            </View>
          </View>
        </View>
      </ScrollView>
    </View>
  );
}

function LinkRow({
  icon,
  name,
  trail,
  first = false,
  onPress,
}: {
  icon: IconName;
  name: string;
  trail: IconName;
  first?: boolean;
  onPress: () => void;
}): React.ReactElement {
  const theme = useTheme();
  return (
    <View
      accessibilityRole="button"
      accessibilityLabel={name}
      onPress={onPress}
      style={{
        flexDirection: "row",
        alignItems: "center",
        gap: SPACE.md,
        height: 48,
        paddingHorizontal: SPACE.lg,
        borderTopWidth: first ? 0 : 1,
        borderColor: theme.pageLine,
        hoverBackgroundColor: theme.pageField,
      }}
    >
      <Icon name={icon} size={18} color={theme.mute} />
      <View style={{ flex: 1 }}>
        <Text style={{ fontSize: TYPE.body, fontWeight: "medium", color: theme.ink }}>{name}</Text>
      </View>
      <Icon name={trail} size={15} color={theme.mute} />
    </View>
  );
}
