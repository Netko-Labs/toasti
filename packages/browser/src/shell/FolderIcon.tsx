import { ScrollView, Svg, Text, View } from "@mirinjs/metal";
import { useState } from "react";
import { inkOnFill } from "../colour.ts";
import type { Action, Folder, SpaceIcon } from "../state/types.ts";
import { RADIUS, SHADOW, SPACE, TYPE, useTheme } from "../theme.ts";
import { IconGrid } from "./IconGrid.tsx";
import { Icon } from "./icons.tsx";
import { SheetButton } from "./parts.tsx";

// A flat front keeps the badge clear of the tab and the disclosure arrow at small sizes.
const SILHOUETTE = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><path d="M1 5.5A2.5 2.5 0 0 1 3.5 3H9l3 3h8.5A2.5 2.5 0 0 1 23 8.5v10a2.5 2.5 0 0 1-2.5 2.5h-17A2.5 2.5 0 0 1 1 18.5Z"/></svg>';

export function FolderMark({ icon, open, target, size = 20 }: {
  icon?: SpaceIcon | null;
  open?: boolean;
  target?: boolean;
  size?: number;
}): React.ReactElement {
  const theme = useTheme();
  const color = target ? theme.accentInk : icon ? theme.ink2 : theme.mute;
  if (!icon) return <Icon name={open || target ? "folder-open" : "folder"} size={size} color={color} weight="fill" />;
  const inner = Math.round(size * 0.52);
  return (
    <View style={{ width: size, height: size, flexShrink: 0 }}>
      <Svg markup={SILHOUETTE} size={size} color={color} />
      <View style={{ position: "absolute", left: (size - inner) / 2, top: (size - inner) / 2 + size / 16 }}>
        <Icon name={icon} size={inner} weight="fill" color={inkOnFill(color)} />
      </View>
    </View>
  );
}

export function FolderIconSheet({ folder, dispatch, height }: {
  folder: Folder;
  dispatch: (action: Action) => void;
  height: number;
}): React.ReactElement {
  const theme = useTheme();
  const [icon, setIcon] = useState<SpaceIcon | null>(folder.icon ?? null);
  return (
    <View style={{ position: "absolute", top: 0, left: 0, right: 0, bottom: 0, alignItems: "center", justifyContent: "center" }}>
      <View
        occlude
        focusTrap
        accessibilityRole="dialog"
        accessibilityLabel="Change folder icon"
        style={{
          width: 356, padding: SPACE.lg, gap: SPACE.lg, backgroundColor: theme.panel,
          borderRadius: RADIUS.sheet, borderWidth: 1, borderColor: theme.popLine, shadow: SHADOW.sheet,
        }}
      >
        <View style={{ flexDirection: "row", alignItems: "center", gap: SPACE.md }}>
          <FolderMark icon={icon} size={42} />
          <View style={{ flex: 1, gap: 2 }}>
            <Text style={{ fontSize: TYPE.caption, color: theme.mute }}>Folder icon</Text>
            <Text numberOfLines={1} style={{ fontSize: 16, fontWeight: "semibold", color: theme.ink }}>{folder.name}</Text>
          </View>
        </View>
        <ScrollView style={{ height: Math.max(100, Math.min(234, height - 192)) }}>
          <IconGrid icon={icon} ink={theme.accentInk} previewInk={theme.accentInk} onPick={setIcon} />
        </ScrollView>
        <View style={{ flexDirection: "row", alignItems: "center", gap: SPACE.sm }}>
          <SheetButton label="Plain folder" onPress={() => setIcon(null)} />
          <View style={{ flex: 1 }} />
          <SheetButton label="Cancel" onPress={() => dispatch({ type: "closeOverlay" })} />
          <SheetButton label="Save" kind="primary" onPress={() => dispatch({ type: "setFolderIcon", folder: folder.id, icon })} />
        </View>
      </View>
    </View>
  );
}
