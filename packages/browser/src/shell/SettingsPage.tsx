/**
 * Settings (`toasti:settings`, ❖,), drawn by Metal in the page area as the
 * experience canvas's Settings board: sections on the left with a search
 * that looks across all of them, grouped rows on the right. What the rows
 * are and do is `state/settings-page.ts`.
 */
import { ScrollView, Svg, Text, TextInput, View } from "@mirinjs/metal";
import { useMemo, useState } from "react";
import {
  type Control,
  type Group,
  type Row,
  type SectionId,
  type SettingsContext,
  searchSettings,
  settingsSections,
} from "../state/settings-page.ts";
import type { Action, BrowserState } from "../state/types.ts";
import { RADIUS, SHADOW, SPACE, TYPE, useTheme } from "../theme.ts";
import { FolderPicker } from "./FolderPicker.tsx";
import { Icon } from "./icons.tsx";
import { useFieldKeys } from "./field-keys.ts";

const NAV = 232;

const glyph = (d: string): string =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="${d}"/></svg>`;

/** The page's own grounds, from the canvas: white and cream in Light, graphite in Dark. */
function pageLook(dark: boolean) {
  return dark
    ? { page: "#2C2C2E", nav: "#242426", line: "#FFFFFF1A", field: "#3A3A3C", seg: "#1E1E20", off: "#8E8E93", navOn: "#3A3A3C" }
    : { page: "#FFFFFF", nav: "#FBF7F1", line: "#EFE7DC", field: "#F4EEE5", seg: "#FFFFFF", off: "#8F8174", navOn: "#FFFFFF" };
}
type Look = ReturnType<typeof pageLook>;

export function SettingsPage({
  state,
  dispatch,
  context,
}: {
  state: BrowserState;
  dispatch: (action: Action) => void;
  context: SettingsContext;
}): React.ReactElement {
  const theme = useTheme();
  const fieldKeys = useFieldKeys();
  const look = pageLook(theme.dark);
  const [current, setCurrent] = useState<SectionId>("appearance");
  const [query, setQuery] = useState("");
  // The downloads folder's picker, open over the page.
  const [picking, setPicking] = useState(false);
  const folder = context.downloadFolder;
  const setFolder = context.setDownloadFolder;
  const sections = settingsSections(state, setFolder ? { ...context, chooseDownloadFolder: () => setPicking(true) } : context);
  const shown = sections.find((section) => section.id === current) ?? sections[0];
  const searching = query.trim() !== "";
  const groups: Group[] = searching ? searchSettings(sections, query) : (shown?.groups ?? []);
  const run = (action: Action | (() => void)): void => (typeof action === "function" ? action() : dispatch(action));
  return (
    <View style={{ flex: 1, flexDirection: "row", borderRadius: RADIUS.card, overflow: "hidden", backgroundColor: look.page }}>
      <View style={{ width: NAV, paddingTop: SPACE.xl, paddingHorizontal: SPACE.md, paddingBottom: SPACE.lg, gap: SPACE.xs, backgroundColor: look.nav }}>
        <View style={{ paddingHorizontal: SPACE.sm, paddingBottom: SPACE.md }}>
          <Text style={{ fontSize: TYPE.section, fontFamily: "display", fontWeight: "bold", color: theme.ink }}>Settings</Text>
        </View>
        <View
          style={{
            flexDirection: "row",
            alignItems: "center",
            gap: SPACE.sm,
            height: 36,
            paddingLeft: SPACE.sm,
            marginBottom: SPACE.sm,
            borderRadius: RADIUS.control,
            backgroundColor: look.field,
          }}
        >
          <Icon name="search" size={14} color={theme.mute} />
          <View style={{ flex: 1 }}>
            <TextInput
              value={query}
              placeholder="Search settings"
              onChangeText={setQuery}
              onKeyPress={fieldKeys}
              style={{
                height: 34,
                fontSize: TYPE.row,
                color: theme.ink,
                placeholderColor: theme.mute,
                backgroundColor: look.field,
                borderColor: look.field,
                focusBorderColor: look.field,
              }}
            />
          </View>
        </View>
        {sections.map((section) => {
          const on = !searching && section.id === shown?.id;
          return (
            <View
              key={section.id}
              accessibilityRole="button"
              accessibilityLabel={section.name}
              accessibilityState={{ selected: on }}
              onPress={() => {
                setCurrent(section.id);
                setQuery("");
              }}
              style={{
                flexDirection: "row",
                alignItems: "center",
                gap: SPACE.sm,
                height: 36,
                paddingHorizontal: SPACE.sm,
                borderRadius: RADIUS.control,
                backgroundColor: on ? look.navOn : undefined,
                hoverBackgroundColor: on ? undefined : look.field,
                shadow: on && !theme.dark ? SHADOW.lift : undefined,
              }}
            >
              <View
                style={{
                  width: 24,
                  height: 24,
                  borderRadius: 7,
                  alignItems: "center",
                  justifyContent: "center",
                  backgroundColor: on ? theme.accent : look.field,
                }}
              >
                <Svg markup={glyph(section.icon)} size={13} color={on ? "#FFFFFF" : theme.mute} />
              </View>
              <Text style={{ fontSize: TYPE.row, fontWeight: on ? "semibold" : "normal", color: theme.ink }}>{section.name}</Text>
            </View>
          );
        })}
      </View>
      <ScrollView style={{ flex: 1 }}>
        <View style={{ paddingTop: SPACE.xl, paddingHorizontal: SPACE.xxl, paddingBottom: SPACE.xxl, gap: SPACE.lg, maxWidth: 760 }}>
          <Text style={{ fontSize: TYPE.section, fontWeight: "semibold", color: theme.ink }}>{searching ? "Results" : (shown?.name ?? "")}</Text>
          {groups.map((group) => (
            <GroupCard key={group.title} group={group} look={look} run={run} dispatch={dispatch} />
          ))}
          {searching && groups.length === 0 ? (
            <View style={{ alignItems: "center", paddingTop: SPACE.page, gap: SPACE.xs }}>
              <Text style={{ fontSize: TYPE.sheet, fontFamily: "display", fontWeight: "bold", color: theme.ink }}>
                {`No setting is called “${query.trim()}”`}
              </Text>
              <Text style={{ fontSize: TYPE.row, color: theme.mute }}>Try a shorter word, like “theme”, “search” or “tabs”.</Text>
            </View>
          ) : null}
        </View>
      </ScrollView>
      {picking && folder && setFolder ? (
        <FolderPicker
          title="Save downloads to"
          start={folder.path}
          home={context.home ?? "/"}
          onCancel={() => setPicking(false)}
          onPick={(path) => {
            setPicking(false);
            setFolder(path);
          }}
        />
      ) : null}
    </View>
  );
}

function GroupCard({
  group,
  look,
  run,
  dispatch,
}: {
  group: Group;
  look: Look;
  run: (action: Action | (() => void)) => void;
  dispatch: (action: Action) => void;
}): React.ReactElement {
  const theme = useTheme();
  return (
    <View style={{ gap: SPACE.xs }}>
      <View style={{ paddingHorizontal: SPACE.xs }}>
        <Text style={{ fontSize: TYPE.caption, fontWeight: "semibold", color: theme.mute }}>{group.title}</Text>
      </View>
      <View style={{ borderRadius: RADIUS.sheet, borderWidth: 1, borderColor: look.line, overflow: "hidden" }}>
        {group.rows.map((row, index) => (
          <RowView key={row.id} row={row} first={index === 0} look={look} run={run} dispatch={dispatch} />
        ))}
      </View>
    </View>
  );
}

function RowView({
  row,
  first,
  look,
  run,
  dispatch,
}: {
  row: Row;
  first: boolean;
  look: Look;
  run: (action: Action | (() => void)) => void;
  dispatch: (action: Action) => void;
}): React.ReactElement {
  const theme = useTheme();
  const radio = row.control.kind === "radio";
  return (
    <View
      accessibilityRole={radio ? "radio" : undefined}
      accessibilityLabel={radio ? row.name : undefined}
      accessibilityState={radio ? { checked: row.control.kind === "radio" && row.control.on } : undefined}
      onPress={row.control.kind === "radio" ? () => dispatch((row.control as { action: Action }).action) : undefined}
      style={{
        flexDirection: "row",
        alignItems: "center",
        gap: SPACE.lg,
        paddingVertical: SPACE.md,
        paddingHorizontal: SPACE.lg,
        borderTopWidth: first ? 0 : 1,
        borderColor: look.line,
        hoverBackgroundColor: radio ? look.field : undefined,
      }}
    >
      {row.control.kind === "radio" ? <Dot on={row.control.on} look={look} /> : null}
      <View style={{ flex: 1, gap: SPACE.xs }}>
        <Text style={{ fontSize: TYPE.body, fontWeight: "medium", color: theme.ink }}>{row.name}</Text>
        {row.note ? <Text style={{ fontSize: TYPE.caption, color: theme.mute }}>{row.note}</Text> : null}
      </View>
      <ControlView control={row.control} name={row.name} look={look} run={run} dispatch={dispatch} />
    </View>
  );
}

function Dot({ on, look }: { on: boolean; look: Look }): React.ReactElement {
  const theme = useTheme();
  return (
    <View
      style={{
        width: 16,
        height: 16,
        borderRadius: 8,
        borderWidth: on ? 5 : 1.5,
        // The accent's ink, not its fill: the fill is too quiet on graphite (2.5:1).
        borderColor: on ? theme.accentInk : look.off,
      }}
    />
  );
}

function ControlView({
  control,
  name,
  look,
  run,
  dispatch,
}: {
  control: Control;
  name: string;
  look: Look;
  run: (action: Action | (() => void)) => void;
  dispatch: (action: Action) => void;
}): React.ReactElement | null {
  const theme = useTheme();
  const [confirming, setConfirming] = useState(false);
  const segments = useMemo(() => (control.kind === "choice" ? control.options : []), [control]);
  switch (control.kind) {
    case "switch":
      return (
        <View
          accessibilityRole="switch"
          accessibilityLabel={name}
          accessibilityState={{ checked: control.on }}
          onPress={() => run(control.action)}
          style={{ width: 40, height: 24, borderRadius: RADIUS.pill, backgroundColor: control.on ? theme.accent : look.off }}
        >
          <View
            style={{
              position: "absolute",
              top: 3,
              left: control.on ? 19 : 3,
              width: 18,
              height: 18,
              borderRadius: 9,
              backgroundColor: "#FFFFFF",
              shadow: "0 1 2 0 #00000040",
            }}
          />
        </View>
      );
    case "choice":
      return (
        <View style={{ flexDirection: "row", gap: SPACE.xs, padding: SPACE.xs, borderRadius: RADIUS.control, backgroundColor: look.field }}>
          {segments.map((option) => {
            const on = option.id === control.value;
            return (
              <View
                key={option.id}
                accessibilityRole="radio"
                accessibilityLabel={`${name}: ${option.label}`}
                accessibilityState={{ checked: on }}
                onPress={() => dispatch(control.pick(option.id))}
                style={{
                  height: 28,
                  paddingHorizontal: SPACE.md,
                  borderRadius: RADIUS.control,
                  justifyContent: "center",
                  backgroundColor: on ? look.seg : undefined,
                  shadow: on ? SHADOW.lift : undefined,
                }}
              >
                <Text style={{ fontSize: TYPE.row, fontWeight: "medium", color: theme.ink }}>{option.label}</Text>
              </View>
            );
          })}
        </View>
      );
    case "button": {
      // A danger button asks first: its first press turns it into the real one.
      const armed = control.confirm !== undefined && confirming;
      const label = armed ? (control.confirm as string) : control.label;
      return (
        <View
          accessibilityRole="button"
          accessibilityLabel={`${name}: ${label}`}
          onPress={() => {
            if (control.confirm !== undefined && !confirming) return setConfirming(true);
            setConfirming(false);
            run(control.action);
          }}
          style={{
            height: 28,
            paddingHorizontal: SPACE.md,
            borderRadius: RADIUS.control,
            justifyContent: "center",
            backgroundColor: armed || control.danger ? theme.danger : look.field,
            hoverBackgroundColor: armed || control.danger ? undefined : theme.fieldHover,
          }}
        >
          <Text style={{ fontSize: TYPE.row, fontWeight: "medium", color: armed || control.danger ? "#FFFFFF" : theme.ink }}>{label}</Text>
        </View>
      );
    }
    case "text":
      return <Text style={{ fontSize: TYPE.row, fontWeight: "medium", color: theme.mute }}>{control.text}</Text>;
    default:
      return null;
  }
}
