import { Svg, View } from "@mirinjs/metal";
import { tintHex, tintName } from "../glass.ts";
import { useTheme } from "../theme.ts";

// Metal tints each SVG separately. Two half-discs meet at the centre
// and leave a 1 px rim, independent of the selection ring.
const LIGHT_HALF = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1 2"><path d="M1 0A1 1 0 0 0 1 2Z"/></svg>';
const DARK_HALF = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1 2"><path d="M0 0A1 1 0 0 1 0 2Z"/></svg>';

/** Match light and dark is independent of resetting a Space to the browser default. */
export function AutoTintDot({ on, onPress }: { on: boolean; onPress: () => void }): React.ReactElement {
  return <ColourDot size={18} name={tintName("auto")} hex={null} on={on} radio={false} onPress={onPress} />;
}

/** Each tint has a dot, with a separate ring for the selected one. */
export function ColourDot({
  size = 26,
  name,
  hex,
  on,
  radio,
  onPress,
}: {
  size?: number;
  name: string;
  /** Null: Match light and dark. */
  hex: string | null;
  on: boolean;
  radio: boolean;
  onPress: () => void;
}): React.ReactElement {
  const theme = useTheme();
  const half = size / 2 - 1;
  return (
    <View
      accessibilityRole={radio ? "radio" : "button"}
      accessibilityLabel={name}
      accessibilityState={radio ? { checked: on } : { selected: on }}
      focusable
      onPress={onPress}
      style={{
        width: size + 8,
        height: size + 8,
        flexShrink: 0,
        borderRadius: (size + 8) / 2,
        borderWidth: 2,
        borderColor: on ? theme.ink : "#00000000",
        alignItems: "center",
        justifyContent: "center",
      }}
    >
      <View
        style={{
          width: size,
          height: size,
          flexShrink: 0,
          borderRadius: size / 2,
          backgroundColor: hex ?? theme.off,
          flexDirection: "row",
          alignItems: "center",
          justifyContent: "center",
        }}
      >
        {hex === null ? (
          <>
            <Svg markup={LIGHT_HALF} width={half} height={2 * half} color={tintHex("auto", false)} />
            <Svg markup={DARK_HALF} width={half} height={2 * half} color={tintHex("auto", true)} />
          </>
        ) : null}
      </View>
    </View>
  );
}
