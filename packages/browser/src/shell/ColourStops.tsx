/** The colours a sidebar mixes, one to three: a press picks the one the panel's picker changes. */
import { Text, View } from "@mirinjs/metal";
import { MOST_STOPS } from "../glass.ts";
import { RADIUS, TYPE, useTheme } from "../theme.ts";
import { Icon } from "./icons.tsx";

export function ColourStops({ stops, picked, isMoved, onPick, onAdd, onRemove }: {
  stops: readonly string[];
  picked: number;
  /** Drawn lighter or darker than picked, so its words read (`readableStops`). */
  isMoved: boolean;
  onPick: (index: number) => void;
  onAdd: () => void;
  onRemove: () => void;
}): React.ReactElement {
  const theme = useTheme();
  return (
    <View style={{ flexDirection: "row", alignItems: "center", gap: 6, height: 30 }}>
      {stops.map((hex, index) => {
        const on = index === picked;
        return (
          <View
            // biome-ignore lint/suspicious/noArrayIndexKey: a stop is its place
            key={index}
            accessibilityRole="button"
            accessibilityLabel={`Colour ${index + 1} of ${stops.length}: ${hex}`}
            accessibilityState={{ selected: on }}
            focusable
            onPress={() => onPick(index)}
            style={{ width: 30, height: 30, flexShrink: 0, borderRadius: 15, borderWidth: 2, borderColor: on ? theme.ink : "#00000000", alignItems: "center", justifyContent: "center" }}
          >
            <View style={{ width: 22, height: 22, flexShrink: 0, borderRadius: 11, borderWidth: 1, borderColor: theme.line, backgroundColor: hex }} />
          </View>
        );
      })}
      {stops.length < MOST_STOPS ? <Round icon="plus" label="Add a colour" onPress={onAdd} /> : null}
      {stops.length > 1 ? <Round icon="minus" label={`Remove colour ${picked + 1}`} onPress={onRemove} /> : null}
      <View style={{ flex: 1, alignItems: "flex-end" }}>
        <Text numberOfLines={1} style={{ fontSize: TYPE.caption, color: theme.mute }}>
          {isMoved ? "Shifted for text" : stops.length > 1 ? "Gradient" : "One colour"}
        </Text>
      </View>
    </View>
  );
}

function Round({ icon, label, onPress }: { icon: "plus" | "minus"; label: string; onPress: () => void }): React.ReactElement {
  const theme = useTheme();
  return (
    <View
      accessibilityRole="button"
      accessibilityLabel={label}
      focusable
      onPress={onPress}
      style={{ width: 26, height: 26, flexShrink: 0, borderRadius: RADIUS.pill, alignItems: "center", justifyContent: "center", backgroundColor: theme.panelHover, hoverBackgroundColor: theme.fieldHover }}
    >
      <Icon name={icon} size={13} color={theme.ink} weight="bold" />
    </View>
  );
}
