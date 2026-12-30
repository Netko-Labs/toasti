/**
 * "Bring your things along" (the revamp's Import screen,
 * `tasks/hifi` `importSheet()`; `docs/import.md`): the browsers found on
 * this computer, each with its own app icon where the desktop has one, what
 * the picked one holds with a switch per kind Toasti can keep, and Import.
 * Reached from the command bar, Settings › Spaces, and once after first run
 * when another browser is here. Arc's files on Linux come from a folder the
 * person copied, picked in Toasti's folder chooser.
 *
 * Tostada peeks over the sheet (not a money, security or consent moment),
 * unless Classic is on.
 */
// conventions: >300 lines — one sheet and its own small parts; split when next touched
import { Image, Text, View } from "@mirinjs/metal";
import { homedir } from "node:os";
import { useEffect, useMemo, useRef, useState } from "react";
import { appIcon } from "../import/app-icons.ts";
import { arcFolder, type FoundBrowser, type FoundProfile, findBrowsers } from "../import/find.ts";
import { keptBy } from "../import/kept.ts";
import { readProfile } from "../import/profile.ts";
import { browserName, type Imported } from "../import/types.ts";
import { importCounts, type ImportPicks } from "../state/import.ts";
import type { Action, BrowserState } from "../state/types.ts";
import { RADIUS, SHADOW, SPACE, TYPE, useTheme } from "../theme.ts";
import { FolderPicker } from "./FolderPicker.tsx";
import { type IconName, Icon } from "./icons.tsx";
import { TOSTADA_PEEK } from "./NewTabPage.tsx";
import { SheetButton } from "./parts.tsx";

/** Arc stops working then (its sunset FAQ). */
const ARC_CLOSES = Date.UTC(2026, 11, 22);
const WIDTH = 540;
const number = new Intl.NumberFormat("en-US");
const plural = (n: number, one: string, many = `${one}s`) => `${number.format(n)} ${n === 1 ? one : many}`;

/** A browser to pick: one found here, or Arc from a copied folder (Linux). */
interface Choice {
  browser: FoundBrowser["browser"];
  profiles: FoundProfile[];
  /** Arc on Linux: its files are a folder the person picks. */
  fromFolder?: boolean;
}

export function choicesFor(found: FoundBrowser[], platform: NodeJS.Platform): Choice[] {
  const arcHere = found.some((b) => b.browser === "arc");
  return [...(arcHere || platform !== "linux" ? [] : [{ browser: "arc" as const, profiles: [], fromFolder: true }]), ...found];
}

/** The browser picked at first: Arc where it was found, else the first found, else Arc from a folder. */
export function firstPick(choices: Choice[]): number {
  const arc = choices.findIndex((c) => c.browser === "arc" && !c.fromFolder);
  if (arc !== -1) return arc;
  return Math.max(0, choices.findIndex((c) => !c.fromFolder));
}

/** What the sheet's lines say the picked browser holds, and which switches show. */
/** Whether any line shown is on. A line is on unless it was switched off, as its switch and the bridge read it. */
export function anyPicked(lines: readonly { id: keyof ImportPicks }[], picks: ImportPicks): boolean {
  return lines.some((line) => picks[line.id] !== false);
}

export function importLines(data: Imported): { id: keyof ImportPicks; icon: IconName; name: string; count: string }[] {
  const counts = importCounts(data);
  const lines: { id: keyof ImportPicks; icon: IconName; name: string; count: string }[] = [];
  if (counts.spaces > 0) lines.push({ id: "spaces", icon: "palette", name: "Spaces, with their icons and colours", count: number.format(counts.spaces) });
  if (counts.tabs > 0) {
    const folders = counts.folders > 0 ? ` · ${plural(counts.folders, "folder")}` : "";
    lines.push({ id: "tabs", icon: "pin", name: "Pinned tabs and folders", count: `${plural(counts.tabs, "tab")}${folders}` });
  }
  if (counts.favorites > 0) lines.push({ id: "favorites", icon: "star", name: "Favorites", count: number.format(counts.favorites) });
  // Into Chrome's own bookmarks and history (`docs/bridge.md`, "Bookmarks"; "History").
  if (counts.bookmarks > 0) lines.push({ id: "bookmarks", icon: "bookmark-simple", name: "Bookmarks", count: number.format(counts.bookmarks) });
  const pages = data.historyPages?.length ?? 0;
  if (pages > 0) lines.push({ id: "history", icon: "clock-counter-clockwise", name: "History", count: plural(pages, "page") });
  return lines;
}

interface ImportProps {
  state: BrowserState;
  dispatch: (action: Action) => void;
  /** What the engine can do; null without one. */
  features: ReadonlySet<string> | null;
}

export function ImportLayer({ state, dispatch, features }: ImportProps): React.ReactElement | null {
  // Offered once, after first run, when another browser is here.
  const welcome = useRef(state.welcome);
  useEffect(() => {
    if (welcome.current && !state.welcome && findBrowsers().length > 0) dispatch({ type: "openImport" });
    welcome.current = state.welcome;
  }, [state.welcome, dispatch]);
  if (state.overlay?.kind !== "import") return null;
  return <ImportSheet state={state} dispatch={dispatch} features={features} />;
}

function ImportSheet({ state, dispatch, features }: ImportProps): React.ReactElement {
  const theme = useTheme();
  const choices = useMemo(() => choicesFor(findBrowsers(), process.platform), []);
  const [pick, setPick] = useState<{ choice: number; profile: number }>(() => ({ choice: firstPick(choices), profile: 0 }));
  const [arcCopy, setArcCopy] = useState<FoundProfile | null>(null);
  const [choosing, setChoosing] = useState(false);
  const [missing, setMissing] = useState(false);
  const [read, setRead] = useState<Imported | null>(null);
  const [picks, setPicks] = useState<ImportPicks>({ spaces: true, tabs: true, favorites: true });
  const [done, setDone] = useState(false);
  const choice = choices[pick.choice];
  const profile = choice?.fromFolder ? arcCopy : (choice?.profiles[pick.profile] ?? null);

  // Read the picked profile a moment after it is picked, so "Reading…" shows first.
  useEffect(() => {
    setRead(null);
    if (!profile) return;
    const timer = setTimeout(() => setRead(readProfile(profile)), 16);
    return () => clearTimeout(timer);
  }, [profile]);

  const close = () => dispatch({ type: "closeOverlay" });
  const { data, left } = read ? keptBy(features, read) : { data: null, left: null };
  const from = choice ? browserName(choice.browser) : "";
  const lines = data ? importLines(data) : [];
  const anything = anyPicked(lines, picks);
  const arcPicked = choice?.browser === "arc";
  const subtitle = done
    ? `Undo takes back the Spaces, tabs and Favorites while Toasti stays open. Bookmarks and history stay.`
    : choices.length === 0
      ? "Toasti didn't find another browser on this computer."
      : arcPicked && Date.now() < ARC_CLOSES
        ? choice?.fromFolder
          ? "Arc closes on 22 December. Pick the Arc folder you copied from your Mac or PC."
          : "Arc closes on 22 December. Toasti found it on this computer."
        : "Toasti found these on this computer. Pick one.";
  const record = state.lastImport;

  return (
    <View style={{ position: "absolute", top: 0, left: 0, right: 0, bottom: 0, alignItems: "center" }}>
      <View accessibilityLabel="Close" onPress={close} style={{ position: "absolute", top: 0, left: 0, right: 0, bottom: 0, backgroundColor: theme.scrim }} />
      <View
        accessibilityRole="dialog"
        accessibilityLabel="Bring your things along"
        style={{
          marginTop: 84,
          width: WIDTH,
          borderRadius: 24,
          backgroundColor: theme.panel,
          borderWidth: 1,
          borderColor: theme.popLine,
          shadow: SHADOW.sheet,
          overflow: "hidden",
        }}
      >
        {state.prefs.classic ? null : (
          <View style={{ height: 108, alignItems: "center", justifyContent: "flex-end", backgroundColor: theme.dark ? "#1B2A3D" : "#DCE8F4" }}>
            <Image source={TOSTADA_PEEK} style={{ width: 150, height: 90 }} />
          </View>
        )}
        <View style={{ paddingTop: 22, paddingHorizontal: 28, paddingBottom: 24, gap: SPACE.lg }}>
          <View style={{ gap: SPACE.xs }}>
            <Text style={{ fontSize: 26, fontFamily: "display", fontWeight: "semibold", color: theme.ink }}>
              {done ? "Your things are here" : "Bring your things along"}
            </Text>
            <Text style={{ fontSize: TYPE.body, color: theme.mute }}>{subtitle}</Text>
          </View>
          {done && record ? (
            <Text style={{ fontSize: TYPE.body, color: theme.ink }}>{doneLine(record.counts, record.from)}</Text>
          ) : (
            <>
              {choices.length > 0 ? (
                <View style={{ flexDirection: "row", flexWrap: "wrap", gap: SPACE.sm }}>
                  {choices.map((c, i) => (
                    <BrowserChip
                      key={c.browser}
                      browser={c.browser}
                      on={i === pick.choice}
                      onPress={() => {
                        setPick({ choice: i, profile: 0 });
                        if (c.fromFolder && !arcCopy) setChoosing(true);
                      }}
                    />
                  ))}
                </View>
              ) : null}
              {choice && choice.profiles.length > 1 ? (
                <View style={{ flexDirection: "row", flexWrap: "wrap", gap: SPACE.xs }}>
                  {choice.profiles.map((p, i) => (
                    <Chip key={p.dir} label={p.label} on={i === pick.profile} small onPress={() => setPick({ ...pick, profile: i })} />
                  ))}
                </View>
              ) : null}
              {choice?.fromFolder ? (
                <View style={{ flexDirection: "row", alignItems: "center", gap: SPACE.sm }}>
                  <Icon name="folder" size={16} color={theme.mute} />
                  <View style={{ flex: 1 }}>
                    <Text numberOfLines={1} style={{ fontSize: TYPE.row, color: missing ? theme.danger : theme.mute }}>
                      {missing ? "No StorableSidebar.json in that folder." : arcCopy ? arcCopy.sidebar ?? "" : "No folder picked yet."}
                    </Text>
                  </View>
                  <SheetButton label={arcCopy ? "Change…" : "Pick folder…"} onPress={() => setChoosing(true)} />
                </View>
              ) : null}
              {profile && data === null ? <Text style={{ fontSize: TYPE.row, color: theme.mute }}>Reading…</Text> : null}
              {data ? (
                lines.length === 0 ? (
                  <Text style={{ fontSize: TYPE.row, color: theme.mute }}>{left ? leftLine(left) : "Nothing here Toasti can keep yet."}</Text>
                ) : (
                  <View>
                    {lines.map((line) => (
                      <Line
                        key={line.id}
                        icon={line.icon}
                        name={line.name}
                        count={line.count}
                        on={picks[line.id] !== false}
                        onChange={(on) => setPicks({ ...picks, [line.id]: on })}
                      />
                    ))}
                    {left ? (
                      <View style={{ paddingTop: SPACE.sm }}>
                        <Text style={{ fontSize: TYPE.caption, color: theme.mute }}>{leftLine(left)}</Text>
                      </View>
                    ) : null}
                  </View>
                )
              ) : null}
            </>
          )}
          <View style={{ flexDirection: "row", alignItems: "center", gap: 10 }}>
            <Text style={{ fontSize: TYPE.caption, fontWeight: "medium", color: theme.mute }}>Nothing leaves this computer.</Text>
            <View style={{ flex: 1 }} />
            {done ? (
              <>
                <SheetButton
                  label="Undo"
                  onPress={() => {
                    dispatch({ type: "undoImport" });
                    close();
                  }}
                />
                <SheetButton label="Done" kind="primary" onPress={close} />
              </>
            ) : (
              <>
                <SheetButton label="Not now" onPress={close} />
                <SheetButton
                  label={from ? `Import from ${from}` : "Import"}
                  kind="primary"
                  enabled={data !== null && anything}
                  onPress={() => {
                    if (!data) return;
                    dispatch({ type: "importApply", data, picks });
                    setDone(true);
                  }}
                />
              </>
            )}
          </View>
        </View>
      </View>
      {choosing ? (
        <FolderPicker
          title="The Arc folder you copied"
          start={homedir()}
          home={homedir()}
          onCancel={() => setChoosing(false)}
          onPick={(folder) => {
            setChoosing(false);
            const found = arcFolder(folder);
            setMissing(found === null);
            if (found) setArcCopy(found);
          }}
        />
      ) : null}
    </View>
  );
}

function leftLine(left: string): string {
  return `This version of Toasti can't bring ${left} yet.`;
}

function doneLine(counts: { spaces: number; tabs: number; folders: number; favorites: number }, from: string): string {
  const parts = [
    ...(counts.spaces > 0 ? [plural(counts.spaces, "Space")] : []),
    ...(counts.tabs > 0 ? [plural(counts.tabs, "pinned tab")] : []),
    ...(counts.folders > 0 ? [plural(counts.folders, "folder")] : []),
    ...(counts.favorites > 0 ? [plural(counts.favorites, "Favorite")] : []),
  ];
  if (parts.length === 0) return `Everything from ${from} was here already.`;
  const list = parts.length === 1 ? parts[0] : `${parts.slice(0, -1).join(", ")} and ${parts.at(-1)}`;
  return `Brought ${list} from ${from}.`;
}

function BrowserChip({ browser, on, onPress }: { browser: Choice["browser"]; on: boolean; onPress: () => void }): React.ReactElement {
  const icon = useMemo(() => appIcon(browser), [browser]);
  return <Chip label={browserName(browser)} on={on} icon={icon} onPress={onPress} />;
}

function Chip({
  label,
  on,
  icon,
  small = false,
  onPress,
}: {
  label: string;
  on: boolean;
  icon?: string | null;
  small?: boolean;
  onPress: () => void;
}): React.ReactElement {
  const theme = useTheme();
  const height = small ? 28 : 40;
  return (
    <View
      accessibilityRole="radio"
      accessibilityLabel={label}
      accessibilityState={{ checked: on }}
      onPress={onPress}
      style={{
        height,
        minWidth: small ? 0 : 88,
        flexGrow: small ? 0 : 1,
        paddingHorizontal: small ? SPACE.md : 14,
        flexDirection: "row",
        alignItems: "center",
        justifyContent: "center",
        gap: 6,
        borderRadius: RADIUS.pill,
        backgroundColor: on ? theme.accentWash : theme.field,
        hoverBackgroundColor: on ? undefined : theme.fieldHover,
        borderWidth: 2,
        borderColor: on ? theme.accentInk : "transparent",
      }}
    >
      {on ? <Icon name="check" size={14} color={theme.accentInk} /> : null}
      {icon ? <Image source={icon} style={{ width: 18, height: 18 }} /> : null}
      <Text style={{ fontSize: small ? TYPE.caption : TYPE.row, fontWeight: "semibold", color: on ? theme.accentInk : theme.ink }}>{label}</Text>
    </View>
  );
}

function Line({
  icon,
  name,
  count,
  on,
  onChange,
}: {
  icon: IconName;
  name: string;
  count: string;
  on: boolean;
  onChange: (on: boolean) => void;
}): React.ReactElement {
  const theme = useTheme();
  return (
    <View style={{ height: 44, flexDirection: "row", alignItems: "center", gap: SPACE.md, borderBottomWidth: 1, borderColor: theme.line }}>
      <Icon name={icon} size={18} color={theme.mute} />
      <View style={{ flex: 1 }}>
        <Text numberOfLines={1} style={{ fontSize: TYPE.body, fontWeight: "medium", color: theme.ink }}>
          {name}
        </Text>
      </View>
      <Text style={{ fontSize: TYPE.row, fontWeight: "medium", color: theme.mute }}>{count}</Text>
      <View
        accessibilityRole="switch"
        accessibilityLabel={name}
        accessibilityState={{ checked: on }}
        onPress={() => onChange(!on)}
        style={{
          width: 36,
          height: 20,
          flexShrink: 0,
          borderRadius: RADIUS.pill,
          backgroundColor: on ? theme.accent : theme.off,
          justifyContent: "center",
          paddingLeft: on ? 18 : 2,
        }}
      >
        <View style={{ width: 16, height: 16, flexShrink: 0, borderRadius: 8, backgroundColor: "#FFFFFF", shadow: SHADOW.lift }} />
      </View>
    </View>
  );
}
