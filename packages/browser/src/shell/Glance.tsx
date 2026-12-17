/**
 * Glance, drawn (the high-fidelity screens' `Glance`, `tasks/hifi`): a link's page in a card over
 * the dimmed page, with its buttons beside it (close, open as a tab, open in split) and its keys
 * under it (Escape closes it, ❖↩ keeps it as a tab). The card's place is `glanceRect`'s
 * (`state/split.ts`); what each button does is an action (`docs/bridge.md`, "Split view and Glance").
 */
import { Text, View } from "@mirinjs/metal";
import { type Platform, shortcutLabel } from "../platform.ts";
import { glanceRect } from "../state/split.ts";
import type { Action, Tab } from "../state/types.ts";
import { RADIUS, SHADOW, SPACE, useTheme } from "../theme.ts";
import { Icon, type IconName } from "./icons.tsx";

type Dispatch = (action: Action) => void;

/** The words on the dimmed page under the card: light in both themes, over the scrim. */
const HINT_INK = "#FFFFFFD9";

export function GlanceLayer({
  glance,
  area,
  canSplit,
  platform,
  dispatch,
  children,
}: {
  glance: Tab;
  /** The page area's size: the card and its buttons are placed in it. */
  area: { width: number; height: number };
  /** Whether a pane can still be added ("Open in split"). */
  canSplit: boolean;
  platform: Platform;
  dispatch: Dispatch;
  /** The Glance's page: its embed, or the stub's stand-in. */
  children: React.ReactNode;
}): React.ReactElement {
  const theme = useTheme();
  const card = glanceRect(area.width, area.height);
  const close = (): void => dispatch({ type: "close", tab: glance.id });
  const title = glance.title || glance.url;
  return (
    // The Glance covers what is behind it for every button and the wheel: the pages under it hear
    // nothing (their own menus included) while it is up; the card's page, drawn over it, hears all.
    <View occlude style={{ position: "absolute", left: 0, top: 0, right: 0, bottom: 0 }}>
      {/* The page under it, dimmed; a press there puts the Glance away. */}
      <View
        accessibilityRole="button"
        accessibilityLabel="Close the Glance"
        onPress={close}
        style={{ position: "absolute", left: 0, top: 0, right: 0, bottom: 0, borderRadius: 12, backgroundColor: theme.scrim }}
      />
      <View
        accessibilityLabel={`Glance: ${title}`}
        style={{
          position: "absolute",
          left: card.x,
          top: card.y,
          width: card.width,
          height: card.height,
          borderRadius: RADIUS.card,
          borderWidth: 1,
          borderColor: theme.popLine,
          overflow: "hidden",
          shadow: SHADOW.sheet,
        }}
      >
        {children}
      </View>
      <View style={{ position: "absolute", left: card.x + card.width + 10, top: card.y, gap: SPACE.sm }}>
        <SideButton icon="close" label="Close the Glance" onPress={close} />
        <SideButton icon="goTo" label="Open as a tab" primary onPress={() => dispatch({ type: "keepGlance", tab: glance.id })} />
        {canSplit ? <SideButton icon="split" label="Open in split" onPress={() => dispatch({ type: "glanceToPane", tab: glance.id })} /> : null}
      </View>
      <View
        style={{
          position: "absolute",
          left: card.x,
          top: card.y + card.height + 12,
          width: card.width,
          flexDirection: "row",
          alignItems: "center",
          justifyContent: "center",
          gap: 6,
        }}
      >
        <Cap label="Esc" />
        <View style={{ marginRight: 10 }}>
          <Text style={{ fontSize: 12, fontWeight: "medium", color: HINT_INK }}>close</Text>
        </View>
        {glanceKeepKeys(platform).map((key) => (
          <Cap key={key} label={key} />
        ))}
        <Text style={{ fontSize: 12, fontWeight: "medium", color: HINT_INK }}>open as a tab</Text>
      </View>
    </View>
  );
}

/** ❖↵ as its caps: "❖", "↵" (Ctrl and ↵ where Ctrl is the shortcut key), the return key as the command bar writes it. */
export function glanceKeepKeys(platform: Platform): string[] {
  const label = shortcutLabel(platform, "↵");
  return label.includes("+") ? label.split("+") : [...label];
}

/** A button beside the card: a 36 px circle (controls are round), the primary one in the accent. */
function SideButton({ icon, label, primary = false, onPress }: { icon: IconName; label: string; primary?: boolean; onPress: () => void }): React.ReactElement {
  const theme = useTheme();
  return (
    <View
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      style={{
        width: 36,
        height: 36,
        flexShrink: 0,
        borderRadius: RADIUS.control,
        alignItems: "center",
        justifyContent: "center",
        backgroundColor: primary ? theme.accent : theme.panel,
        hoverBackgroundColor: primary ? undefined : theme.panelHover,
        borderWidth: primary ? 0 : 1,
        borderColor: theme.popLine,
        shadow: SHADOW.pop,
      }}
    >
      <Icon name={icon} size={16} color={primary ? "#FFFFFF" : theme.ink} />
    </View>
  );
}

function Cap({ label }: { label: string }): React.ReactElement {
  const theme = useTheme();
  return (
    <View
      style={{
        minWidth: 20,
        height: 20,
        flexShrink: 0,
        paddingHorizontal: 5,
        borderRadius: 6,
        borderWidth: 1,
        borderColor: theme.popLine,
        backgroundColor: theme.panel,
        alignItems: "center",
        justifyContent: "center",
      }}
    >
      <Text style={{ fontSize: 11, fontWeight: "semibold", color: theme.ink }}>{label}</Text>
    </View>
  );
}
