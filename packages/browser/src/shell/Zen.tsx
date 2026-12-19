/**
 * Zen mode (the Zen board): only the page. The sidebar, the gutters and the
 * window's controls go, as for a fullscreen page (`Shell.tsx` treats Zen as
 * filling the window). On Windows the top-right corner can still reveal
 * the controls. The address comes back as a pill at the top when the
 * pointer reaches the window's top edge, with a clean link to copy and the
 * way out; a hint says how to leave as Zen starts; Escape leaves (the
 * shell takes Escape from the page while Zen is on, `pass-keys.ts`).
 */
import { Text, View } from "@mirinjs/metal";
import { useEffect, useRef, useState } from "react";
import type { GlassLook } from "../glass.ts";
import { showAddress } from "../state/address.ts";
import { cleanLink } from "../state/clean-link.ts";
import { internalPage, internalTitle } from "../state/internal.ts";
import type { Action, Tab } from "../state/types.ts";
import { RADIUS, SHADOW, SPACE, TYPE, useTheme } from "../theme.ts";
import { useCopy } from "./clipboard.ts";
import { Icon, type IconName } from "./icons.tsx";
import { Favicon, GlassTint, Keycaps } from "./parts.tsx";
import { fitHost } from "./sidebar-fit.ts";

/** How long the hint stays as Zen starts. */
export const ZEN_HINT_MS = 3000;
/** How long the pill stays once the pointer has left it. */
const LINGER_MS = 600;
/** The strip at the top edge that brings the pill. */
const EDGE = 6;

export function ZenLayer({
  on,
  cornerWidth,
  tab,
  look,
  dispatch,
}: {
  on: boolean;
  cornerWidth: number;
  tab: Tab | null;
  look: GlassLook;
  dispatch: (action: Action) => void;
}): React.ReactElement | null {
  const [hint, setHint] = useState(false);
  const [shown, setShown] = useState(false);
  const away = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => {
    setShown(false);
    setHint(on);
    if (!on) return;
    const timer = setTimeout(() => setHint(false), ZEN_HINT_MS);
    return () => clearTimeout(timer);
  }, [on]);
  useEffect(() => () => void (away.current && clearTimeout(away.current)), []);
  if (!on) return null;
  const hover = (inside: boolean): void => {
    if (away.current) clearTimeout(away.current);
    away.current = null;
    if (inside) setShown(true);
    else away.current = setTimeout(() => setShown(false), LINGER_MS);
  };
  return (
    <View style={{ position: "absolute", top: 0, left: 0, right: 0, bottom: 0 }}>
      {/* The window's top edge: the pointer there brings the address. */}
      <View accessibilityLabel="Show the address" occlude onHoverChange={hover} style={{ position: "absolute", top: 0, left: 0, right: cornerWidth, height: EDGE }} />
      {shown ? (
        <View style={{ position: "absolute", top: 10, left: 0, right: 0, alignItems: "center" }}>
          <View occlude onHoverChange={hover}>
            <AddressPill tab={tab} look={look} dispatch={dispatch} />
          </View>
        </View>
      ) : null}
      {hint ? <Hint look={look} /> : null}
    </View>
  );
}

function AddressPill({ tab, look, dispatch }: { tab: Tab | null; look: GlassLook; dispatch: (action: Action) => void }): React.ReactElement {
  const theme = useTheme();
  const copy = useCopy();
  const shown = tab ? showAddress(tab.url) : null;
  const page = tab ? internalPage(tab.url) : null;
  const own = page ? internalTitle(page) : null;
  const web = tab !== null && /^https?:/.test(tab.url);
  return (
    <View
      material={look.material}
      materialTint={look.materialTint}
      style={{
        flexDirection: "row",
        alignItems: "center",
        gap: SPACE.sm,
        height: 34,
        maxWidth: 560,
        paddingLeft: 10,
        paddingRight: 5,
        borderRadius: RADIUS.pill,
        backgroundColor: theme.panel,
        borderWidth: 1,
        borderColor: theme.popLine,
        shadow: SHADOW.pop,
      }}
    >
      <GlassTint color={look.tint} radius={RADIUS.pill} />
      <View
        accessibilityRole="button"
        accessibilityLabel={tab ? `Address: ${tab.url}` : "Search or type an address"}
        onPress={() => dispatch({ type: "openCommand", newTab: false, address: true })}
        style={{ flexDirection: "row", alignItems: "center", gap: SPACE.sm }}
      >
        {tab ? <Favicon favicon={tab.favicon} size={16} /> : null}
        {/* Whole words: the path is cut by length (`shortRest`), so nothing here shrinks. */}
        <View style={{ flexDirection: "row", alignItems: "center", flexShrink: 0 }}>
          <View style={{ flexShrink: 0 }}>
            <Text style={{ fontSize: TYPE.row, fontWeight: "semibold", color: theme.ink }}>{own ?? (shown ? fitHost(shown.host, 280) : "Search or type an address")}</Text>
          </View>
          {!own && shown && shown.rest !== "" ? (
            <View style={{ flexShrink: 0 }}>
              <Text style={{ fontSize: TYPE.row, fontWeight: "medium", color: theme.mute }}>{shortRest(shown.rest)}</Text>
            </View>
          ) : null}
        </View>
      </View>
      <View style={{ width: 1, height: 14, backgroundColor: theme.line }} />
      {web && tab ? <Round icon="link" label="Copy a clean link" onPress={() => copy(cleanLink(tab.url))} /> : null}
      <Round icon="arrows-in" label="Leave Zen mode" onPress={() => dispatch({ type: "zen", on: false })} />
    </View>
  );
}

/** The path after the host, cut to the pill's room. */
export function shortRest(rest: string, most = 36): string {
  return rest.length > most ? `${rest.slice(0, most - 1)}…` : rest;
}

function Round({ icon, label, onPress }: { icon: IconName; label: string; onPress: () => void }): React.ReactElement {
  const theme = useTheme();
  return (
    <View
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      style={{ width: 24, height: 24, flexShrink: 0, borderRadius: RADIUS.pill, alignItems: "center", justifyContent: "center", hoverBackgroundColor: theme.fieldHover }}
    >
      <Icon name={icon} size={13} color={theme.mute} />
    </View>
  );
}

function Hint({ look }: { look: GlassLook }): React.ReactElement {
  const theme = useTheme();
  return (
    <View
      accessibilityRole="alert"
      accessibilityLabel="Zen mode: Escape to leave"
      style={{ position: "absolute", bottom: 18, left: 0, right: 0, alignItems: "center" }}
    >
      <View
        material={look.material}
        materialTint={look.materialTint}
        style={{
          flexDirection: "row",
          alignItems: "center",
          gap: SPACE.sm,
          height: 32,
          paddingHorizontal: 12,
          borderRadius: RADIUS.pill,
          backgroundColor: theme.panel,
          borderWidth: 1,
          borderColor: theme.popLine,
          shadow: SHADOW.pop,
        }}
      >
        <GlassTint color={look.tint} radius={RADIUS.pill} />
        <Text style={{ fontSize: TYPE.caption, fontWeight: "semibold", color: theme.ink }}>Zen mode</Text>
        <Keycaps label="Esc" whole />
        <Text style={{ fontSize: TYPE.caption, color: theme.mute }}>to leave</Text>
      </View>
    </View>
  );
}
