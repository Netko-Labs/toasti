/**
 * "Sidebar glass": the panel that customizes the sidebar's glass (the glass
 * mockup, https://claude.ai/artifact/1i2JxRpcfxWrVFRWWk6gRz `GlassTint`).
 * Opened from the palette button at the end of the Spaces row or the
 * command bar's "Customize sidebar"; Escape or a press outside closes it.
 * Rows: the title and Reset, the Frosted glass switch, the tint swatches,
 * then (frosted only) the opacity slider and the blur. Every change applies
 * at once. It sits on thick glass with the same tint (solid when the glass
 * is off), its words in the ink that surface takes.
 */
import { ScrollView, Text, useHostProtocol, View } from "@mirinjs/metal";
import {
  BLURS,
  type GlassLook,
  type GlassSettings,
  glassOpacity,
  MAX_OPACITY,
  MIN_OPACITY,
  TINTS,
  tintName,
} from "../glass.ts";
import type { Action, SidebarSide } from "../state/types.ts";
import { RADIUS, SHADOW, SPACE, TYPE, useTheme } from "../theme.ts";
import { GlassTint } from "./parts.tsx";
import { type Size, useSize } from "./size.ts";
import { SIDEBAR_WIDTH } from "./Sidebar.tsx";

type Dispatch = (action: Action) => void;

const SWATCH = 30;
const EDGE = 12;
const SWATCH_ROW = TINTS.length * (SWATCH + 6) + (TINTS.length - 1) * SPACE.sm;
const WIDTH = SWATCH_ROW + 2 * (SPACE.lg + 1);

/** Stay next to the sidebar when possible and slide over it in smaller windows. */
export function glassPanelFit(win: Size, side: SidebarSide, systemBlur: boolean) {
  const width = Math.max(0, Math.min(WIDTH, win.width - 2 * EDGE));
  const inset = Math.min(SIDEBAR_WIDTH + EDGE, win.width - width - EDGE);
  const maxHeight = Math.max(0, win.height - EDGE - (systemBlur ? 44 : EDGE));
  return { width, maxHeight, left: side === "left" ? inset : win.width - inset - width };
}
/** What an opacity key step moves, percent. */
const STEP = 5;

export function GlassPanel({
  glass,
  side,
  systemBlur = false,
  dark,
  look,
  dispatch,
}: {
  glass: GlassSettings;
  side: SidebarSide;
  systemBlur?: boolean;
  dark: boolean;
  /** The raised surfaces' look (`glassLook(…, true)`). */
  look: GlassLook;
  dispatch: Dispatch;
}): React.ReactElement {
  const theme = useTheme();
  const [win, onLayout] = useSize();
  const { width, left, maxHeight } = glassPanelFit(win, side, systemBlur);
  const set = (change: Partial<GlassSettings>): void => dispatch({ type: "setGlass", glass: change });
  return (
    <View occlude onLayout={onLayout} style={{ position: "absolute", top: 0, left: 0, right: 0, bottom: 0 }}>
      <View
        accessibilityLabel="Close sidebar glass"
        onPress={() => dispatch({ type: "customize", open: false })}
        style={{ position: "absolute", top: 0, left: 0, right: 0, bottom: 0 }}
      />
      <View
        accessibilityRole="dialog"
        accessibilityLabel="Sidebar glass"
        occlude
        material={look.material}
        materialTint={look.materialTint}
        style={{
          position: "absolute",
          left,
          bottom: EDGE,
          width,
          maxHeight,
          borderRadius: RADIUS.card,
          borderWidth: 1,
          borderColor: theme.popLine,
          backgroundColor: look.solid,
          shadow: SHADOW.pop,
        }}
      >
        <GlassTint color={look.tint} radius={RADIUS.card - 1} />
        <ScrollView style={{ maxHeight: Math.max(0, maxHeight - 2) }}>
          <View style={{ padding: SPACE.lg, gap: maxHeight < 330 ? SPACE.md : SPACE.lg }}>
            <View style={{ flexDirection: "row", alignItems: "center" }}>
              <Text style={{ fontSize: TYPE.body, fontWeight: "semibold", color: theme.ink }}>Sidebar glass</Text>
              <View
                accessibilityRole="button"
                accessibilityLabel="Reset sidebar glass"
                onPress={() => dispatch({ type: "resetGlass" })}
                style={{ marginLeft: "auto", paddingVertical: SPACE.xs, paddingHorizontal: SPACE.sm, borderRadius: RADIUS.chip, hoverBackgroundColor: theme.fieldHover }}
              >
                <Text style={{ fontSize: 12, color: theme.mute }}>Reset</Text>
              </View>
            </View>
            <View style={{ flexDirection: "row", alignItems: "center" }}>
              <Text style={{ fontSize: 13, color: theme.ink }}>Frosted glass</Text>
              <Switch on={glass.on} label="Frosted glass" onChange={(on) => set({ on })} />
            </View>
            <View style={{ gap: 8 }}>
              <Text style={{ fontSize: 12, color: theme.mute }}>Tint</Text>
              <View style={{ flexDirection: "row", flexWrap: "wrap", gap: SPACE.sm }}>
                {TINTS.map((tint) => (
                  <Swatch
                    key={tint.id}
                    name={tint.name}
                    hex={tint.hex}
                    on={tint.id === glass.tint}
                    dark={dark}
                    onPress={() => set({ tint: tint.id })}
                  />
                ))}
              </View>
              <Text style={{ fontSize: 12, color: theme.ink }}>{tintName(glass.tint)}</Text>
            </View>
            {glass.on ? (
              <>
                <Opacity value={glassOpacity(glass, dark)} onChange={(opacity) => set({ opacity })} />
                {systemBlur ? null : <Blur value={glass.blur} onChange={(blur) => set({ blur })} />}
              </>
            ) : null}
            <Text style={{ fontSize: 12, color: theme.mute }}>
              {systemBlur
                ? "macOS sets the blur. Reduce Transparency keeps the sidebar solid."
                : "Text turns dark or light, whichever reads better on the tint. The same glass is behind the floating sidebar and the command bar."}
            </Text>
          </View>
        </ScrollView>
      </View>
    </View>
  );
}

function Switch({ on, label, onChange }: { on: boolean; label: string; onChange: (on: boolean) => void }): React.ReactElement {
  const theme = useTheme();
  return (
    <View
      accessibilityRole="switch"
      accessibilityLabel={label}
      accessibilityState={{ checked: on }}
      onPress={() => onChange(!on)}
      style={{
        marginLeft: "auto",
        width: 36,
        height: 20,
        borderRadius: RADIUS.pill,
        backgroundColor: on ? theme.accent : theme.dark ? "#8E8E93" : "#8F8174",
        justifyContent: "center",
        paddingLeft: on ? 18 : 2,
      }}
    >
      <View style={{ width: 16, height: 16, flexShrink: 0, borderRadius: 8, backgroundColor: "#FFFFFF", shadow: SHADOW.lift }} />
    </View>
  );
}

function Swatch({
  name,
  hex,
  on,
  dark,
  onPress,
}: {
  name: string;
  /** Null: Auto, half white and half graphite. */
  hex: string | null;
  on: boolean;
  dark: boolean;
  onPress: () => void;
}): React.ReactElement {
  const theme = useTheme();
  const roles = useHostProtocol()?.accessRoles === true;
  return (
    <View
      accessibilityRole={roles ? "radio" : "button"}
      accessibilityLabel={name}
      accessibilityState={{ selected: on }}
      onPress={onPress}
      style={{
        width: SWATCH + 6,
        height: SWATCH + 6,
        flexShrink: 0,
        borderRadius: (SWATCH + 6) / 2,
        borderWidth: 2,
        borderColor: on ? theme.accentInk : "#00000000",
        alignItems: "center",
        justifyContent: "center",
      }}
    >
      <View
        style={{
          width: SWATCH - 2,
          height: SWATCH - 2,
          flexShrink: 0,
          borderRadius: (SWATCH - 2) / 2,
          borderWidth: 1,
          borderColor: theme.line,
          backgroundColor: hex ?? (dark ? "#1C1C1E" : "#FFFFFF"),
          overflow: "hidden",
          flexDirection: "row",
          alignItems: "center",
          justifyContent: "center",
        }}
      >
        {hex === null ? (
          <>
            <View style={{ position: "absolute", top: 0, bottom: 0, left: 0, width: (SWATCH - 2) / 2, backgroundColor: "#FFFFFF" }} />
            <View style={{ position: "absolute", top: 0, bottom: 0, right: 0, width: (SWATCH - 2) / 2, backgroundColor: "#1C1C1E" }} />
            <View style={{ paddingHorizontal: 3, borderRadius: 4, backgroundColor: "#FFFFFFE6" }}>
              <Text style={{ fontSize: 10, fontWeight: "semibold", color: "#262B28" }}>A</Text>
            </View>
          </>
        ) : null}
      </View>
    </View>
  );
}

function Opacity({ value, onChange }: { value: number; onChange: (value: number) => void }): React.ReactElement {
  const theme = useTheme();
  const roles = useHostProtocol()?.accessRoles === true;
  const fraction = (value - MIN_OPACITY) / (MAX_OPACITY - MIN_OPACITY);
  return (
    <View style={{ gap: 6 }}>
      <View style={{ flexDirection: "row" }}>
        <Text style={{ fontSize: 12, color: theme.mute }}>Opacity</Text>
        <View style={{ marginLeft: "auto" }}>
          <Text style={{ fontSize: 12, color: theme.ink }}>{`${value}%`}</Text>
        </View>
      </View>
      <View
        accessibilityRole={roles ? "slider" : undefined}
        accessibilityLabel="Opacity"
        accessibilityValue={roles ? { min: MIN_OPACITY, max: MAX_OPACITY, now: value, text: `${value}%` } : undefined}
        onAccessibilityAction={(event) => onChange(value + (event.action === "increment" ? STEP : -STEP))}
        onPointer={(event) => {
          if (!event.bounds || event.bounds.width <= 0) return;
          const at = Math.min(1, Math.max(0, (event.x - event.bounds.x) / event.bounds.width));
          onChange(MIN_OPACITY + at * (MAX_OPACITY - MIN_OPACITY));
        }}
        style={{ height: 20, justifyContent: "center" }}
      >
        <View style={{ height: 4, borderRadius: 2, backgroundColor: theme.field, borderWidth: 1, borderColor: theme.line }}>
          <View style={{ width: `${Math.round(fraction * 100)}%`, height: 2, borderRadius: 1, backgroundColor: theme.accentInk }} />
        </View>
        <View style={{ position: "absolute", left: 0, right: 0, flexDirection: "row", alignItems: "center" }}>
          <View style={{ width: `${Math.round(fraction * 100)}%` }} />
          <View
            style={{
              marginLeft: -8,
              width: 16,
              height: 16,
              flexShrink: 0,
              borderRadius: 8,
              backgroundColor: "#FFFFFF",
              borderWidth: 1,
              borderColor: "#0000001F",
              shadow: "xs",
            }}
          />
        </View>
      </View>
    </View>
  );
}

function Blur({ value, onChange }: { value: GlassSettings["blur"]; onChange: (blur: GlassSettings["blur"]) => void }): React.ReactElement {
  const theme = useTheme();
  return (
    <View style={{ gap: 6 }}>
      <Text style={{ fontSize: 12, color: theme.mute }}>Blur</Text>
      <View accessibilityRole="tablist" style={{ flexDirection: "row", gap: 2, padding: 2, borderRadius: RADIUS.control, backgroundColor: theme.field }}>
        {BLURS.map((blur) => {
          const on = blur.id === value;
          return (
            <View
              key={blur.id}
              accessibilityRole="tab"
              accessibilityLabel={`Blur: ${blur.name}`}
              accessibilityState={{ selected: on }}
              onPress={() => onChange(blur.id)}
              style={{
                flex: 1,
                height: 28,
                borderRadius: RADIUS.chip,
                alignItems: "center",
                justifyContent: "center",
                backgroundColor: on ? theme.active : undefined,
                hoverBackgroundColor: on ? undefined : theme.fieldHover,
              }}
            >
              <Text style={{ fontSize: 12, color: theme.ink }}>{blur.name}</Text>
            </View>
          );
        })}
      </View>
    </View>
  );
}
