/**
 * The shell's chooser: Metal draws every chooser (CLAUDE.md), so this is a sheet over the page
 * listing one folder's folders, to open one, go up, or use the one shown (Settings › Downloads,
 * Load unpacked), and with `files` its files too, to open one or several or name one to save
 * (Chrome's file dialogs, Install from a file; `state/folders.ts` reads them).
 */
import { ScrollView, Text, TextInput, View } from "@mirinjs/metal";
import { useMemo, useState } from "react";
import { filesIn, homeShort, parentFolder, saveName, subfolders } from "../state/folders.ts";
import { HEIGHT, RADIUS, SPACE, TYPE, useTheme } from "../theme.ts";
import { Icon } from "./icons.tsx";

/** What a chooser of files picks: one to open, several, or a name to save as. */
export interface FileChoice {
  mode: "open" | "openMulti" | "save";
  /** The extensions it offers (no dot), or null for every file. */
  extensions: readonly string[] | null;
  /** Whether the person may see every file anyway ("All files"). */
  allFiles: boolean;
  /** A save's suggested name. */
  name?: string;
  onPick: (paths: string[]) => void;
}

export function FolderPicker({
  title,
  start,
  home,
  onPick,
  onCancel,
  files,
}: {
  title: string;
  /** The folder it opens on. */
  start: string;
  home: string;
  /** A folder chooser's answer; unused with `files`. */
  onPick?: (folder: string) => void;
  onCancel: () => void;
  files?: FileChoice;
}): React.ReactElement {
  const theme = useTheme();
  const [folder, setFolder] = useState(start);
  const [everyFile, setEveryFile] = useState(false);
  const [chosen, setChosen] = useState<readonly string[]>([]);
  const [name, setName] = useState(files?.name ?? "");
  const folders = useMemo(() => subfolders(folder), [folder]);
  const extensions = files && !everyFile ? files.extensions : null;
  const choosing = files !== undefined;
  const listed = useMemo(() => (choosing ? filesIn(folder, extensions) : []), [choosing, folder, extensions]);
  const up = parentFolder(folder);
  const join = (part: string) => (folder === "/" ? `/${part}` : `${folder}/${part}`);
  const open = (to: string) => {
    setFolder(to);
    setChosen([]);
  };
  const choose = (file: string) => {
    if (!files) return;
    if (files.mode === "save") return setName(file);
    if (files.mode === "open") return setChosen([file]);
    setChosen(chosen.includes(file) ? chosen.filter((f) => f !== file) : [...chosen, file]);
  };
  const saving = saveName(name);
  const ready = !files || (files.mode === "save" ? saving !== null : chosen.length > 0);
  const done = () => {
    if (!files) return onPick?.(folder);
    if (files.mode === "save") return saving !== null && files.onPick([join(saving)]);
    if (chosen.length > 0) files.onPick(chosen.map(join));
  };
  const empty = folders.length === 0 && listed.length === 0;
  return (
    <View style={{ position: "absolute", top: 0, left: 0, right: 0, bottom: 0, alignItems: "center", justifyContent: "center" }}>
      <View accessibilityLabel="Close" onPress={onCancel} style={{ position: "absolute", top: 0, left: 0, right: 0, bottom: 0, backgroundColor: theme.scrim }} />
      <View
        accessibilityRole="dialog"
        accessibilityLabel={title}
        style={{
          width: 480,
          height: files?.mode === "save" ? 488 : 440,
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
          <SmallButton label="Up" icon="up" enabled={up !== null} onPress={() => up !== null && open(up)} />
          <SmallButton label="Home" icon="home" enabled={folder !== home} onPress={() => open(home)} />
          <View style={{ flex: 1 }}>
            <Text numberOfLines={1} style={{ fontSize: TYPE.row, fontWeight: "medium", color: theme.ink }}>
              {homeShort(folder, home)}
            </Text>
          </View>
          {files?.allFiles && files.extensions ? (
            <View
              accessibilityRole="button"
              accessibilityLabel="All files"
              accessibilityState={{ selected: everyFile }}
              onPress={() => setEveryFile(!everyFile)}
              style={{
                height: 26,
                paddingHorizontal: SPACE.md,
                borderRadius: 13,
                justifyContent: "center",
                backgroundColor: everyFile ? theme.accent : theme.field,
                hoverBackgroundColor: everyFile ? undefined : theme.fieldHover,
              }}
            >
              <Text style={{ fontSize: TYPE.caption, fontWeight: "semibold", color: everyFile ? "#FFFFFF" : theme.ink }}>All files</Text>
            </View>
          ) : null}
        </View>
        <View style={{ flex: 1, borderRadius: RADIUS.frame, borderWidth: 1, borderColor: theme.line, overflow: "hidden" }}>
          <ScrollView style={{ flex: 1 }}>
            {empty ? (
              <View style={{ padding: SPACE.lg }}>
                <Text style={{ fontSize: TYPE.row, color: theme.mute }}>{files ? "Nothing in here." : "No folders in here."}</Text>
              </View>
            ) : (
              <>
                {folders.map((entry) => (
                  <Entry key={`d:${entry}`} label={entry} icon="folder" action={`Open ${entry}`} onPress={() => open(join(entry))} />
                ))}
                {listed.map((entry) => (
                  <Entry
                    key={`f:${entry}`}
                    label={entry}
                    icon="file"
                    action={files?.mode === "save" ? `Save as ${entry}` : `Choose ${entry}`}
                    selected={chosen.includes(entry)}
                    onPress={() => choose(entry)}
                  />
                ))}
              </>
            )}
          </ScrollView>
        </View>
        {files?.mode === "save" ? (
          <TextInput
            value={name}
            autoFocus
            placeholder="Name"
            onChangeText={setName}
            onSubmitEditing={done}
            style={{
              height: HEIGHT.row,
              fontSize: TYPE.body,
              color: theme.ink,
              placeholderColor: theme.mute,
              backgroundColor: theme.field,
              paddingLeft: SPACE.md,
              paddingRight: SPACE.md,
              borderRadius: RADIUS.control,
              borderColor: theme.line,
              focusBorderColor: theme.focus,
            }}
          />
        ) : null}
        <View style={{ flexDirection: "row", gap: SPACE.sm }}>
          <View style={{ flex: 1 }} />
          <SheetButton label="Cancel" onPress={onCancel} />
          <SheetButton label={!files ? "Use this folder" : files.mode === "save" ? "Save" : "Open"} enabled={ready} onPress={done} primary />
        </View>
      </View>
    </View>
  );
}

function Entry({
  label,
  icon,
  action,
  selected = false,
  onPress,
}: {
  label: string;
  icon: "folder" | "file";
  action: string;
  selected?: boolean;
  onPress: () => void;
}): React.ReactElement {
  const theme = useTheme();
  return (
    <View
      accessibilityRole="button"
      accessibilityLabel={action}
      accessibilityState={{ selected }}
      onPress={onPress}
      style={{
        flexDirection: "row",
        alignItems: "center",
        gap: SPACE.sm,
        height: 34,
        paddingHorizontal: SPACE.md,
        backgroundColor: selected ? theme.accent : undefined,
        hoverBackgroundColor: selected ? undefined : theme.fieldHover,
      }}
    >
      <Icon name={icon} size={15} color={selected ? "#FFFFFF" : theme.mute} weight={selected ? "fill" : "regular"} />
      <View style={{ flex: 1 }}>
        <Text numberOfLines={1} style={{ fontSize: TYPE.row, color: selected ? "#FFFFFF" : theme.ink }}>
          {label}
        </Text>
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

function SheetButton({
  label,
  onPress,
  primary,
  enabled = true,
}: {
  label: string;
  onPress: () => void;
  primary?: boolean;
  enabled?: boolean;
}): React.ReactElement {
  const theme = useTheme();
  return (
    <View
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled: !enabled }}
      onPress={enabled ? onPress : undefined}
      style={{
        opacity: enabled ? 1 : 0.5,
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
