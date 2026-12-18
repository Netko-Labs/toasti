/**
 * Settings (`toasti:settings`, ❖,), drawn by Metal in the page area as the
 * high-fidelity canvas's Settings and SettingsLight boards: sections on the
 * left with a search that looks across all of them, grouped rows on the
 * right. What the rows are and do is `state/settings-page.ts`. Its look is
 * the boards': the page's own ground (true black in Dark unless the person
 * turns it off, Flour in Light), pill sections with the one showing washed
 * and its icon filled, the theme as thumbnails, and the rows in cards.
 */
import { ScrollView, Text, TextInput, View } from "@mirinjs/metal";
import { useEffect, useMemo, useState } from "react";
import {
  type Control,
  NO_LOCAL,
  type Group,
  type Press,
  type Row,
  type SectionId,
  type SettingsContext,
  type SettingsLocal,
  searchSettings,
  settingsSections,
} from "../state/settings-page.ts";
import type { Action, BrowserState, ThemeSetting } from "../state/types.ts";
import { RADIUS, SHADOW, SPACE, SWITCH_OFF, themeFor, TYPE, useTheme } from "../theme.ts";
import { FolderPicker } from "./FolderPicker.tsx";
import { Icon, isIconName } from "./icons.tsx";
import { useFieldKeys } from "./field-keys.ts";
import { PageSearch } from "./page-parts.tsx";
import { PermissionChip, PermissionChoices } from "./SiteControls.tsx";

const NAV = 232;

/** The page's own colours (the theme's: true black or Collie night in Dark, Flour in Light), and a picked segment's. */
function pageLook(theme: ReturnType<typeof useTheme>) {
  return {
    page: theme.page,
    line: theme.pageLine,
    field: theme.pageField,
    hover: theme.pageHover,
    seg: theme.dark ? theme.pageHover : theme.card,
    off: SWITCH_OFF,
  };
}
type Look = ReturnType<typeof pageLook>;
type Run = (press: Press) => void;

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
  const look = pageLook(theme);
  const [current, setCurrent] = useState<SectionId>((state.settingsAt?.section as SectionId | undefined) ?? "appearance");
  const [query, setQuery] = useState("");
  // Sites' search and the language being looked for, while the page is open.
  const [local, setLocalState] = useState<SettingsLocal>(NO_LOCAL);
  const setLocal = (change: Partial<SettingsLocal>) => setLocalState((was) => ({ ...was, ...change }));
  // "All site settings" (and the like) open a section, again each time it is asked.
  const asked = state.settingsAt;
  useEffect(() => {
    if (!asked) return;
    setCurrent(asked.section as SectionId);
    setQuery("");
  }, [asked?.n]);
  // Chrome is asked for the sites each time Sites shows.
  const refreshSites = context.chrome?.refreshSites;
  useEffect(() => {
    if (current === "sites" && query.trim() === "") refreshSites?.();
  }, [current, query === "", refreshSites]);
  // The downloads folder's picker, open over the page.
  const [picking, setPicking] = useState(false);
  const folder = context.downloadFolder;
  const setFolder = context.setDownloadFolder;
  const withPage: SettingsContext = { ...context, local, setLocal, ...(setFolder ? { chooseDownloadFolder: () => setPicking(true) } : {}) };
  const sections = settingsSections(state, withPage);
  const shown = sections.find((section) => section.id === current) ?? sections[0];
  const searching = query.trim() !== "";
  const groups: Group[] = searching ? searchSettings(sections, query) : (shown?.groups ?? []);
  const run: Run = (press) => {
    if (typeof press === "function") return press();
    for (const action of Array.isArray(press) ? press : [press]) dispatch(action);
  };
  return (
    <View style={{ flex: 1, flexDirection: "row", borderRadius: RADIUS.card, overflow: "hidden", backgroundColor: look.page }}>
      <View
        accessibilityLabel="Settings"
        style={{ width: NAV, paddingTop: 20, paddingHorizontal: SPACE.md, paddingBottom: SPACE.lg, gap: 2, borderRightWidth: 1, borderColor: look.line }}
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
        <View style={{ paddingTop: 22, paddingHorizontal: 44, paddingBottom: SPACE.xxl, maxWidth: 820 }}>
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

function GroupCard({ group, look, run, dispatch }: { group: Group; look: Look; run: Run; dispatch: (action: Action) => void }): React.ReactElement {
  const theme = useTheme();
  return (
    <View>
      <View style={{ height: 20, justifyContent: "center", marginTop: 20, marginBottom: SPACE.sm, paddingHorizontal: SPACE.xs }}>
        <Text style={{ fontSize: TYPE.caption, fontWeight: "semibold", color: theme.mute }}>{group.title}</Text>
      </View>
      {group.bare ? (
        group.rows.map((row) => <ControlView key={row.id} control={row.control} name={row.name} look={look} run={run} dispatch={dispatch} />)
      ) : (
        <View style={{ borderRadius: RADIUS.card, borderWidth: 1, borderColor: look.line, backgroundColor: theme.card, overflow: "hidden" }}>
          {group.rows.map((row, index) => (
            <RowView key={row.id} row={row} first={index === 0} look={look} run={run} dispatch={dispatch} />
          ))}
        </View>
      )}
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
  run: Run;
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
        minHeight: row.icon !== undefined ? 46 : 54,
        paddingVertical: row.icon !== undefined ? 6 : 10,
        paddingLeft: row.icon !== undefined ? SPACE.lg + 22 : SPACE.lg,
        paddingRight: SPACE.lg,
        // A site's permission sits under its site, with no line between them.
        borderTopWidth: first || row.icon !== undefined ? 0 : 1,
        borderColor: look.line,
        hoverBackgroundColor: radio ? look.field : undefined,
      }}
    >
      {row.control.kind === "radio" ? <Dot on={row.control.on} look={look} /> : null}
      {row.icon !== undefined ? <Icon name={isIconName(row.icon) ? row.icon : "sliders-horizontal"} size={17} color={theme.mute} /> : null}
      <View style={{ flex: 1, minWidth: 160, gap: 1 }}>
        <Text style={{ fontSize: TYPE.body, fontWeight: "medium", color: theme.ink }}>{row.name}</Text>
        {row.note ? <Text style={{ fontSize: TYPE.caption, fontWeight: "medium", color: theme.mute }}>{row.note}</Text> : null}
      </View>
      <View style={{ flexShrink: 1 }}>
        <ControlView control={row.control} name={row.name} look={look} run={run} dispatch={dispatch} />
      </View>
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

const THEMES: { id: ThemeSetting; label: string }[] = [
  { id: "system", label: "Auto" },
  { id: "light", label: "Light" },
  { id: "dark", label: "Dark" },
];

/** A window in little, by day or after dark: the sidebar's lines and the page. */
function MiniWindow({ dark, trueBlack = false }: { dark: boolean; trueBlack?: boolean }): React.ReactElement {
  const preview = themeFor(dark, undefined, false, { trueBlack });
  const bar = preview.fieldHover;
  const line = preview.line;
  return (
    <View style={{ flex: 1, flexDirection: "row", gap: 5, padding: 6, backgroundColor: preview.toolbar }}>
      <View style={{ width: 30, gap: 4 }}>
        <View style={{ height: 6, borderRadius: 3, backgroundColor: bar }} />
        <View style={{ width: 22, height: 4, borderRadius: 2, backgroundColor: line }} />
        <View style={{ width: 26, height: 4, borderRadius: 2, backgroundColor: line }} />
      </View>
      <View style={{ flex: 1, borderRadius: 5, backgroundColor: preview.card }} />
    </View>
  );
}

function ThemeThumbs({ value, trueBlack, pick, dispatch }: { value: ThemeSetting; trueBlack: boolean; pick: (id: ThemeSetting) => Action; dispatch: (action: Action) => void }): React.ReactElement {
  const theme = useTheme();
  return (
    <View style={{ flexDirection: "row", gap: 14 }}>
      {THEMES.map((option) => {
        const on = option.id === value;
        return (
          <View
            key={option.id}
            accessibilityRole="radio"
            accessibilityLabel={`Theme: ${option.label}`}
            accessibilityState={{ checked: on }}
            onPress={() => dispatch(pick(option.id))}
            style={{ flex: 1, gap: SPACE.sm }}
          >
            <View style={{ height: 88, padding: 2, borderRadius: 14, borderWidth: 2, borderColor: on ? theme.accentInk : "#00000000" }}>
              <View style={{ flex: 1, flexDirection: "row", borderRadius: 10, overflow: "hidden", borderWidth: on ? 0 : 1, borderColor: theme.pageLine }}>
                {option.id === "system" ? (
                  <>
                    <MiniWindow dark={false} />
                    <MiniWindow dark trueBlack={trueBlack} />
                  </>
                ) : (
                  <MiniWindow dark={option.id === "dark"} trueBlack={trueBlack} />
                )}
              </View>
            </View>
            <View style={{ flexDirection: "row", gap: 6, justifyContent: "center", alignItems: "center" }}>
              {on ? <Icon name="check" size={13} color={theme.accentInk} weight="bold" /> : null}
              <Text style={{ fontSize: TYPE.row, fontWeight: on ? "semibold" : "medium", color: on ? theme.ink : theme.mute }}>{option.label}</Text>
            </View>
          </View>
        );
      })}
    </View>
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
  run: Run;
  dispatch: (action: Action) => void;
}): React.ReactElement | null {
  const theme = useTheme();
  const [confirming, setConfirming] = useState(false);
  const [open, setOpen] = useState(false);
  const segments = useMemo(() => (control.kind === "choice" ? control.options : []), [control]);
  switch (control.kind) {
    case "themes":
      return <ThemeThumbs value={control.value} trueBlack={control.trueBlack} pick={control.pick} dispatch={dispatch} />;
    case "swatches":
      return (
        <View style={{ flexDirection: "row", flexWrap: "wrap", justifyContent: "flex-end", gap: 2 }}>
          {control.options.map((option) => {
            const on = option.id === control.value;
            return (
              <View
                key={option.id}
                accessibilityRole="radio"
                accessibilityLabel={`${name}: ${option.label}`}
                accessibilityState={{ checked: on }}
                onPress={() => dispatch(control.pick(option.id))}
                style={{
                  width: 30,
                  height: 30,
                  flexShrink: 0,
                  borderRadius: 15,
                  borderWidth: 2,
                  borderColor: on ? theme.accentInk : "#00000000",
                  alignItems: "center",
                  justifyContent: "center",
                }}
              >
                <View style={{ width: 22, height: 22, flexShrink: 0, borderRadius: 11, backgroundColor: theme.dark ? option.dark : option.light }} />
              </View>
            );
          })}
        </View>
      );
    case "chips":
      return (
        <View style={{ flexDirection: "row", flexWrap: "wrap", justifyContent: "flex-end", gap: 6 }}>
          {control.options.map((option) => {
            const on = option.id === control.value;
            return (
              <View
                key={option.id}
                accessibilityRole="radio"
                accessibilityLabel={`${name}: ${option.label}`}
                accessibilityState={{ checked: on }}
                onPress={() => dispatch(control.pick(option.id))}
                style={{
                  height: 26,
                  paddingHorizontal: 10,
                  borderRadius: 13,
                  justifyContent: "center",
                  backgroundColor: on ? theme.accentWash : look.field,
                  hoverBackgroundColor: on ? undefined : look.hover,
                }}
              >
                <Text style={{ fontSize: TYPE.caption, fontWeight: "semibold", color: on ? theme.accentInk : theme.mute }}>{option.label}</Text>
              </View>
            );
          })}
        </View>
      );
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
        <View style={{ flexDirection: "row", gap: SPACE.xs, padding: 3, borderRadius: RADIUS.control, backgroundColor: look.field }}>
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
                <Text style={{ fontSize: TYPE.row, fontWeight: on ? "semibold" : "medium", color: on ? theme.ink : theme.mute }}>{option.label}</Text>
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
            height: 30,
            paddingHorizontal: SPACE.md,
            borderRadius: RADIUS.control,
            justifyContent: "center",
            backgroundColor: armed ? theme.dangerFill : look.field,
            hoverBackgroundColor: armed ? undefined : look.hover,
          }}
        >
          <Text style={{ fontSize: TYPE.row, fontWeight: "semibold", color: armed ? "#FFFFFF" : control.danger ? theme.danger : theme.ink }}>{label}</Text>
        </View>
      );
    }
    case "text":
      return <Text style={{ fontSize: TYPE.row, fontWeight: "medium", color: theme.mute }}>{control.text}</Text>;
    case "actions":
      return (
        <View style={{ flexDirection: "row", gap: 2 }}>
          {control.items.map((item) => (
            <View
              key={item.label}
              accessibilityRole="button"
              accessibilityLabel={item.label}
              accessibilityState={{ disabled: item.disabled === true }}
              onPress={item.disabled ? undefined : () => run(item.press)}
              style={{
                width: 30,
                height: 30,
                flexShrink: 0,
                borderRadius: 15,
                alignItems: "center",
                justifyContent: "center",
                hoverBackgroundColor: item.disabled ? undefined : look.hover,
                opacity: item.disabled ? 0.35 : 1,
              }}
            >
              <Icon name={item.icon} size={16} color={theme.mute} />
            </View>
          ))}
        </View>
      );
    case "search":
      return <PageSearch value={control.value} hint={control.hint} width={320} onChange={control.change} />;
    case "permission":
      return (
        <View style={{ alignItems: "flex-end", gap: 6 }}>
          <PermissionChip label={name} setting={control.setting} open={open} toggle={() => setOpen(!open)} />
          {open ? (
            <PermissionChoices
              options={control.options}
              setting={control.setting}
              own
              set={(setting) => {
                setOpen(false);
                control.set(setting);
              }}
            />
          ) : null}
        </View>
      );
    default:
      return null;
  }
}
