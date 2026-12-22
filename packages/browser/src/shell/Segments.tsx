/** A few pages of one panel or sheet, side by side in a pill. */
import { Text, View } from "@mirinjs/metal";
import { RADIUS, SHADOW, TYPE, useTheme } from "../theme.ts";
import { surfaceIsDark } from "./parts.tsx";

export function Segments<T extends string>({ label, pages, page, onPick }: {
  label: string;
  pages: readonly T[];
  page: T;
  onPick: (page: T) => void;
}): React.ReactElement {
  const theme = useTheme();
  return (
    <View
      accessibilityRole="radiogroup"
      accessibilityLabel={label}
      style={{ flexDirection: "row", flexShrink: 0, padding: 3, gap: 2, borderRadius: RADIUS.control, backgroundColor: theme.panelHover }}
    >
      {pages.map((name) => {
        const on = name === page;
        return (
          <View
            key={name}
            accessibilityRole="radio"
            accessibilityLabel={name}
            accessibilityState={{ checked: on }}
            focusable
            onPress={() => onPick(name)}
            style={{
              flex: 1, height: 28, borderRadius: RADIUS.chip, alignItems: "center", justifyContent: "center",
              backgroundColor: on ? (surfaceIsDark(theme) ? theme.active : "#FFFFFF") : undefined,
              shadow: on ? SHADOW.lift : undefined,
            }}
          >
            <Text style={{ fontSize: TYPE.row, fontWeight: on ? "semibold" : "medium", color: on ? theme.ink : theme.mute }}>{name}</Text>
          </View>
        );
      })}
    </View>
  );
}
