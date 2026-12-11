/**
 * Where the page goes. With Chrome as the engine it is Chrome's window, an
 * `<Embed>` showing the active tab; without, a stand-in drawn from the tab
 * (its site's color and name, lines for text) that says so.
 */
import { Embed, Text, View } from "@mirinjs/metal";
import type { Tab } from "../state/types.ts";
import { useTheme } from "../theme.ts";
import { Favicon } from "./parts.tsx";

const LINE_WIDTHS = [92, 85, 96, 70, 88, 64, 90, 78];

export function Page({ tab, pageSocket }: { tab: Tab | null; pageSocket?: string }): React.ReactElement {
  if (pageSocket === undefined) return tab === null ? <NoTabs /> : <StubPage tab={tab} />;
  // The embed stays while a Space is empty (Chrome still shows a tab), under
  // the empty Space's panel.
  return (
    <View style={{ flex: 1 }}>
      <Embed socket={pageSocket} style={{ flex: 1, borderRadius: 10 }} />
      {tab?.loading ? <LoadBar progress={tab.progress ?? 0} /> : null}
      {tab === null ? (
        <View style={{ position: "absolute", top: 0, left: 0, right: 0, bottom: 0 }}>
          <NoTabs />
        </View>
      ) : null}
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
        borderRadius: 10,
        backgroundColor: theme.panel,
        alignItems: "center",
        justifyContent: "center",
        gap: 6,
      }}
    >
      <Text style={{ fontSize: 15, color: theme.ink, fontWeight: "semibold" }}>No tabs in this Space</Text>
      <Text style={{ fontSize: 13, color: theme.mute }}>Open one from the sidebar or the command bar.</Text>
    </View>
  );
}

function StubPage({ tab }: { tab: Tab }): React.ReactElement {
  const theme = useTheme();
  const site = new URL(tab.url).host;
  return (
    <View style={{ flex: 1, borderRadius: 10, overflow: "hidden", backgroundColor: "#FFFFFF", shadow: "sm" }}>
      <View
        style={{
          flexDirection: "row",
          alignItems: "center",
          gap: 10,
          height: 48,
          paddingHorizontal: 20,
          borderBottomWidth: 1,
          borderColor: "#ECE8E0",
        }}
      >
        <Favicon color={tab.color} letter={tab.letter} size={20} />
        <Text style={{ fontSize: 14, fontWeight: "bold", color: "#1E2320" }}>{site}</Text>
      </View>
      <View style={{ height: 180, backgroundColor: tab.color, opacity: 0.85 }} />
      <View style={{ padding: 24, gap: 12 }}>
        <Text style={{ fontSize: 22, fontWeight: "bold", color: "#1E2320" }}>{tab.title}</Text>
        {LINE_WIDTHS.map((width, i) => (
          <View
            // biome-ignore lint/suspicious/noArrayIndexKey: fixed decoration
            key={i}
            style={{ width: `${width}%`, height: 9, borderRadius: 5, backgroundColor: "#E9E6DF" }}
          />
        ))}
      </View>
      <View style={{ position: "absolute", right: 12, bottom: 12 }}>
        <View style={{ paddingVertical: 4, paddingHorizontal: 8, borderRadius: 6, backgroundColor: theme.accentWash }}>
          <Text style={{ fontSize: 11, color: theme.accentInk }}>Prototype: Chromium draws the page here</Text>
        </View>
      </View>
    </View>
  );
}
