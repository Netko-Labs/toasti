/** The "Sidebar colour" panel's rows under the colour (`GlassPanel.tsx`): the material, its sliders and the blur. */
import { Text, View } from "@mirinjs/metal";
import { inkOnFill } from "../colour.ts";
import { BLURS, type GlassSettings } from "../glass.ts";
import { RADIUS, SWITCH_OFF, useTheme } from "../theme.ts";
import type { DragPhase } from "./ColourPicker.tsx";

const MAC_MATERIALS = [["liquid", "Liquid Glass"], ["frosted", "Frosted"], ["solid", "Solid"]] as const;

export function MacMaterial({ glass, commit }: {
  glass: GlassSettings;
  commit: (change: Partial<GlassSettings>) => void;
}): React.ReactElement {
  const theme = useTheme();
  const selected = glass.on ? glass.macStyle ?? "liquid" : "solid";
  return (
    <View
      accessibilityRole="radiogroup"
      accessibilityLabel="Sidebar material"
      style={{ flexDirection: "row", padding: 3, borderRadius: RADIUS.control, backgroundColor: theme.panelHover }}
    >
      {MAC_MATERIALS.map(([id, name]) => {
        const on = selected === id;
        return (
          <View
            key={id}
            accessibilityRole="radio"
            accessibilityLabel={name}
            accessibilityState={{ checked: on }}
            focusable
            onPress={() => commit(id === "solid" ? { on: false } : { on: true, macStyle: id })}
            style={{
              flex: id === "liquid" ? 1.5 : 1, height: 28, alignItems: "center", justifyContent: "center",
              borderRadius: RADIUS.control - 2, backgroundColor: on ? theme.active : undefined,
              shadow: on && !theme.dark ? "0 1 2 0 #0000001F" : undefined,
            }}
          >
            <Text style={{ fontSize: 12, fontWeight: on ? "semibold" : "medium", color: on ? theme.ink : theme.mute }}>{name}</Text>
          </View>
        );
      })}
    </View>
  );
}

export function Switch({ on, label, onChange }: { on: boolean; label: string; onChange: (on: boolean) => void }): React.ReactElement {
  const theme = useTheme();
  return (
    <View
      accessibilityRole="switch"
      accessibilityLabel={label}
      accessibilityState={{ checked: on }}
      focusable
      onPress={() => onChange(!on)}
      style={{
        marginLeft: "auto",
        width: 36,
        height: 22,
        borderRadius: RADIUS.pill,
        backgroundColor: on ? theme.accentControl : SWITCH_OFF,
        justifyContent: "center",
        paddingLeft: on ? 17 : 3,
      }}
    >
      <View style={{ width: 16, height: 16, flexShrink: 0, borderRadius: 8, backgroundColor: on ? inkOnFill(theme.accentControl) : "#FFFFFF", shadow: "0 1 2 0 #00000040" }} />
    </View>
  );
}

/** A name, a track and its value: dragged, or walked with the arrows while it has the keyboard. */
export function SliderRow({
  label,
  value,
  min,
  max,
  unit = "%",
  step = 5,
  roles,
  onFocus,
  onChange,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  unit?: "%" | "°";
  step?: number;
  roles: boolean;
  onFocus: (focused: boolean) => void;
  onChange: (value: number, phase: DragPhase) => void;
}): React.ReactElement {
  const theme = useTheme();
  const fraction = max > min ? Math.min(1, Math.max(0, (value - min) / (max - min))) : 1;
  const percent = `${Math.round(fraction * 100)}%` as const;
  const said = `${value}${unit}`;
  return (
    <View style={{ flexDirection: "row", alignItems: "center", gap: 12 }}>
      <View style={{ width: 58 }}>
        <Text style={{ fontSize: 13, fontWeight: "medium", color: theme.ink }}>{label}</Text>
      </View>
      <View
        accessibilityRole={roles ? "slider" : undefined}
        accessibilityLabel={label}
        accessibilityValue={roles ? { min, max, now: value, text: said } : undefined}
        focusable
        onFocusChange={(event) => onFocus(event.focused)}
        onAccessibilityAction={(event) => onChange(value + (event.action === "increment" ? step : -step), "end")}
        onPointer={(event) => {
          if (!event.bounds || event.bounds.width <= 0 || event.phase === "hover") return;
          const at = Math.min(1, Math.max(0, (event.x - event.bounds.x) / event.bounds.width));
          onChange(min + at * (max - min), event.phase === "up" ? "end" : "move");
        }}
        style={{ flex: 1, height: 20, justifyContent: "center" }}
      >
        <View style={{ height: 6, borderRadius: 3, backgroundColor: theme.panelHover }}>
          <View style={{ width: percent, height: 6, borderRadius: 3, backgroundColor: theme.accentControl }} />
        </View>
        <View style={{ position: "absolute", left: 0, right: 0, flexDirection: "row", alignItems: "center" }}>
          <View style={{ width: percent }} />
          <View
            style={{
              marginLeft: -8,
              width: 16,
              height: 16,
              flexShrink: 0,
              borderRadius: 8,
              borderWidth: 2.5,
              borderColor: "#FFFFFF",
              backgroundColor: "#FFFFFF",
              shadow: "0 1 4 0 #00000080",
            }}
          />
        </View>
      </View>
      <View style={{ width: 34, alignItems: "flex-end" }}>
        <Text style={{ fontSize: 12, fontWeight: "medium", color: theme.mute }}>{said}</Text>
      </View>
    </View>
  );
}

export function Blur({ value, onChange }: { value: GlassSettings["blur"]; onChange: (blur: GlassSettings["blur"]) => void }): React.ReactElement {
  const theme = useTheme();
  return (
    <View style={{ flexDirection: "row", alignItems: "center" }}>
      <Text style={{ fontSize: 13, fontWeight: "medium", color: theme.ink }}>Blur</Text>
      <View
        accessibilityRole="tablist"
        accessibilityLabel="Blur"
        focusGroup
        style={{ marginLeft: "auto", flexDirection: "row", gap: 2, padding: 3, borderRadius: RADIUS.pill, backgroundColor: theme.panelHover }}
      >
        {BLURS.map((blur) => {
          const on = blur.id === value;
          return (
            <View
              key={blur.id}
              accessibilityRole="tab"
              accessibilityLabel={`Blur: ${blur.name}`}
              accessibilityState={{ selected: on }}
              focusable
              onPress={() => onChange(blur.id)}
              style={{
                height: 26,
                paddingHorizontal: 13,
                borderRadius: RADIUS.pill,
                justifyContent: "center",
                backgroundColor: on ? (theme.dark ? theme.active : "#FFFFFF") : undefined,
                shadow: on && !theme.dark ? "0 1 2 0 #0000001F" : undefined,
              }}
            >
              <Text style={{ fontSize: 13, fontWeight: on ? "semibold" : "medium", color: on ? theme.ink : theme.mute }}>{blur.name}</Text>
            </View>
          );
        })}
      </View>
    </View>
  );
}
