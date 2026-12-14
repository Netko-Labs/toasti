/**
 * Settings (`toasti:settings`, ❖,), drawn by Metal in the page area as the
 * experience canvas's Settings board: sections on the left with a search
 * that looks across all of them, grouped rows on the right. What the rows
 * are and do is `state/settings-page.ts`. Its look is the Settings board's:
 * true black in Dark (Flour in Light), pill sections with the one showing
 * washed and its icon filled, and the rows in cards.
 */
import { ScrollView, Text, TextInput, View } from "@mirinjs/metal";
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

/** The page's own grounds (`tasks/hifi`'s Settings): Flour in Light, true black in Dark. */
function pageLook(dark: boolean) {
  return dark
    ? { page: "#000000", nav: "#000000", line: "#FFFFFF17", field: "#161A21", seg: "#2A313B", off: "#2A313B", navOn: "#161A21" }
    : { page: "#FAF9F6", nav: "#FAF9F6", line: "#1B212914", field: "#F1F0EC", seg: "#FFFFFF", off: "#D3CFC7", navOn: "#FFFFFF" };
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
      <View
        accessibilityLabel="Settings"
        style={{ width: NAV, paddingTop: 20, paddingHorizontal: SPACE.md, paddingBottom: SPACE.lg, gap: 2, backgroundColor: look.nav, borderRightWidth: 1, borderColor: look.line }}
      >
        <View
          style={{
            flexDirection: "row",
            alignItems: "center",
            gap: 9,
            height: 36,
            paddingLeft: SPACE.md,
            paddingRight: SPACE.md,
            marginBottom: 10,
            borderRadius: 18,
            backgroundColor: look.field,
          }}
        >
          <Icon name="search" size={16} color={theme.mute} />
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
                backgroundColor: "#00000000",
                borderColor: "#00000000",
                focusBorderColor: "#00000000",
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
                gap: 11,
                height: 34,
                paddingHorizontal: SPACE.md,
                borderRadius: 17,
                backgroundColor: on ? theme.accentWash : undefined,
                hoverBackgroundColor: on ? undefined : look.field,
              }}
            >
              <Icon name={section.icon} size={18} color={on ? theme.accentInk : theme.mute} weight={on ? "fill" : "regular"} />
              <Text style={{ fontSize: TYPE.row, fontWeight: on ? "semibold" : "normal", color: on ? theme.ink : theme.mute }}>{section.name}</Text>
            </View>
          );
        })}
      </View>
      <ScrollView style={{ flex: 1 }}>
        <View style={{ paddingTop: 22, paddingHorizontal: 44, paddingBottom: SPACE.xxl, gap: SPACE.lg, maxWidth: 800 }}>
          <View style={{ height: 44, justifyContent: "center" }}>
            <Text style={{ fontSize: TYPE.page, fontFamily: "display", fontWeight: "semibold", color: theme.ink }}>
              {searching ? "Results" : (shown?.name ?? "")}
            </Text>
          </View>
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
    <View style={{ gap: SPACE.sm }}>
      <View style={{ paddingHorizontal: SPACE.xs }}>
        <Text style={{ fontSize: TYPE.caption, fontWeight: "semibold", color: theme.mute }}>{group.title}</Text>
      </View>
      <View style={{ borderRadius: RADIUS.card, borderWidth: 1, borderColor: look.line, backgroundColor: theme.card, overflow: "hidden" }}>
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
        minHeight: 54,
        paddingVertical: 10,
        paddingHorizontal: SPACE.lg,
        borderTopWidth: first ? 0 : 1,
        borderColor: look.line,
        hoverBackgroundColor: radio ? look.field : undefined,
      }}
    >
      {row.control.kind === "radio" ? <Dot on={row.control.on} look={look} /> : null}
      <View style={{ flex: 1, gap: 1 }}>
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
        flexShrink: 0,
        borderRadius: 8,
        borderWidth: on ? 5 : 1.5,
        borderColor: on ? theme.accent : look.off,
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
            backgroundColor: armed || control.danger ? theme.dangerFill : look.field,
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
