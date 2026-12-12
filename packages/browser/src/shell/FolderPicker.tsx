/**
 * The shell's folder picker (Settings › Downloads): Metal draws every
 * chooser (CLAUDE.md), so this is a sheet over the page listing the
 * folders in one place, to open one, go up, or use the one shown
 * (`state/folders.ts` reads them).
 */
import { ScrollView, Text, View } from "@mirinjs/metal";
import { useMemo, useState } from "react";
import { homeShort, parentFolder, subfolders } from "../state/folders.ts";
import { RADIUS, SPACE, TYPE, useTheme } from "../theme.ts";
import { Icon } from "./icons.tsx";

export function FolderPicker({
  title,
  start,
  home,
  onPick,
  onCancel,
}: {
  title: string;
  /** The folder it opens on. */
  start: string;
  home: string;
  onPick: (folder: string) => void;
  onCancel: () => void;
}): React.ReactElement {
  const theme = useTheme();
  const [folder, setFolder] = useState(start);
  const folders = useMemo(() => subfolders(folder), [folder]);
  const up = parentFolder(folder);
  const join = (name: string) => (folder === "/" ? `/${name}` : `${folder}/${name}`);
  return (
    <View style={{ position: "absolute", top: 0, left: 0, right: 0, bottom: 0, alignItems: "center", justifyContent: "center" }}>
      <View accessibilityLabel="Close" onPress={onCancel} style={{ position: "absolute", top: 0, left: 0, right: 0, bottom: 0, backgroundColor: theme.scrim }} />
      <View
        accessibilityRole="dialog"
        accessibilityLabel={title}
        style={{
          width: 480,
          height: 440,
          padding: SPACE.lg,
          gap: SPACE.md,
          borderRadius: RADIUS.sheet,
          backgroundColor: theme.panel,
          borderWidth: 1,
          borderColor: theme.line,
          shadow: "xl",
        }}
      >
        <Text style={{ fontSize: TYPE.sheet, fontFamily: "display", fontWeight: "bold", color: theme.ink }}>{title}</Text>
        <View style={{ flexDirection: "row", alignItems: "center", gap: SPACE.sm }}>
          <SmallButton label="Up" icon="up" enabled={up !== null} onPress={() => up !== null && setFolder(up)} />
          <SmallButton label="Home" icon="home" enabled={folder !== home} onPress={() => setFolder(home)} />
          <View style={{ flex: 1 }}>
            <Text numberOfLines={1} style={{ fontSize: TYPE.row, fontWeight: "medium", color: theme.ink }}>
              {homeShort(folder, home)}
            </Text>
          </View>
        </View>
        <View style={{ flex: 1, borderRadius: RADIUS.control, borderWidth: 1, borderColor: theme.line, overflow: "hidden" }}>
          <ScrollView style={{ flex: 1 }}>
            {folders.length === 0 ? (
              <View style={{ padding: SPACE.lg }}>
                <Text style={{ fontSize: TYPE.row, color: theme.mute }}>No folders in here.</Text>
              </View>
            ) : (
              folders.map((name) => (
                <View
                  key={name}
                  accessibilityRole="button"
                  accessibilityLabel={`Open ${name}`}
                  onPress={() => setFolder(join(name))}
                  style={{ flexDirection: "row", alignItems: "center", gap: SPACE.sm, height: 34, paddingHorizontal: SPACE.md, hoverBackgroundColor: theme.fieldHover }}
                >
                  <Icon name="folder" size={15} color={theme.mute} />
                  <View style={{ flex: 1 }}>
                    <Text numberOfLines={1} style={{ fontSize: TYPE.row, color: theme.ink }}>
                      {name}
                    </Text>
                  </View>
                </View>
              ))
            )}
          </ScrollView>
        </View>
        <View style={{ flexDirection: "row", gap: SPACE.sm }}>
          <View style={{ flex: 1 }} />
          <SheetButton label="Cancel" onPress={onCancel} />
          <SheetButton label="Use this folder" onPress={() => onPick(folder)} primary />
        </View>
      </View>
    </View>
  );
}

function SmallButton({ label, icon, enabled, onPress }: { label: string; icon: "up" | "home"; enabled: boolean; onPress: () => void }): React.ReactElement {
  const theme = useTheme();
  return (
    <View
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled: !enabled }}
      onPress={enabled ? onPress : undefined}
      style={{
        width: 30,
        height: 30,
        flexShrink: 0,
        borderRadius: RADIUS.control,
        alignItems: "center",
        justifyContent: "center",
        backgroundColor: theme.field,
        hoverBackgroundColor: enabled ? theme.fieldHover : undefined,
        opacity: enabled ? 1 : 0.5,
      }}
    >
      <Icon name={icon} size={15} color={theme.ink} />
    </View>
  );
}

function SheetButton({ label, onPress, primary }: { label: string; onPress: () => void; primary?: boolean }): React.ReactElement {
  const theme = useTheme();
  return (
    <View
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      style={{
        height: 34,
        paddingHorizontal: SPACE.lg,
        borderRadius: RADIUS.control,
        justifyContent: "center",
        backgroundColor: primary ? theme.accent : theme.field,
        hoverBackgroundColor: primary ? undefined : theme.fieldHover,
      }}
    >
      <Text style={{ fontSize: TYPE.row, fontWeight: "semibold", color: primary ? "#FFFFFF" : theme.ink }}>{label}</Text>
    </View>
  );
}
