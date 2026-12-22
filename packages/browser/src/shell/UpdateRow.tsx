/** The sidebar's row for a downloaded update, over the Spaces. Nothing shows before it is ready. */
import { Text, View } from "@mirinjs/metal";
import { HEIGHT, RADIUS, SPACE, TYPE, useTheme } from "../theme.ts";
import { Icon } from "./icons.tsx";
import { useUpdates } from "./updates.ts";

export function UpdateRow(): React.ReactElement | null {
  const theme = useTheme();
  const updates = useUpdates();
  const kind = updates?.status.kind;
  if (!updates || (kind !== "ready" && kind !== "installing")) return null;
  const label = kind === "ready" ? "Restart to update" : "Installing the update";
  return (
    <View
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={kind === "ready" ? updates.install : undefined}
      style={{
        flexDirection: "row",
        alignItems: "center",
        gap: SPACE.sm,
        height: HEIGHT.row,
        flexShrink: 0,
        paddingHorizontal: 10,
        borderRadius: RADIUS.item,
        backgroundColor: theme.active,
      }}
    >
      <Icon name="arrows-clockwise" size={16} color={theme.activeInk} />
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text numberOfLines={1} style={{ fontSize: TYPE.row, fontWeight: "semibold", color: theme.activeInk }}>
          {label}
        </Text>
      </View>
    </View>
  );
}
