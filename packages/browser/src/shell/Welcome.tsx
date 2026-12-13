/**
 * First run (no settings file at start; the experience canvas's FirstRun
 * board) and the search engine ask: Metal sheets over the window. First
 * run is welcome, a search engine (none picked, shuffled; Continue waits
 * for a choice, "Choose later" skips this step alone and "Skip setup" all
 * of them), light or dark, and done (with Back, to change either). The
 * sheet keeps 16 px from the window's edges: in a short window its header
 * and actions stay put and the step between them scrolls. Importing from
 * another browser and the default-browser ask aren't built yet, so they
 * aren't steps. Skipped, the first search asks for an
 * engine (`EngineAsk`, decided 2026-12-11).
 */
import { Image, ScrollView, Text, useWindowChrome, View } from "@mirinjs/metal";
import { assets } from "../paths.ts";
import { resolve } from "node:path";
import { useMemo, useState } from "react";
import { type Platform, shortcutLabel } from "../platform.ts";
import { engineOf, type SearchEngine, shuffledEngines } from "../state/search.ts";
import type { Action, BrowserState, ThemeSetting } from "../state/types.ts";
import { HEIGHT, RADIUS, SHADOW, SPACE, TYPE, useTheme } from "../theme.ts";
import { SheetButton } from "./parts.tsx";
import { type Size, useSize } from "./size.ts";

const ASSETS = resolve(assets, "pages");
const STEPS = 4;

const THEMES: { id: ThemeSetting; label: string; note: string }[] = [
  { id: "system", label: "System", note: "Follows the desktop" },
  { id: "light", label: "Light", note: "Warm and bright" },
  { id: "dark", label: "Dark", note: "Graphite" },
];

/** The room a sheet keeps from the window's edges, each side. */
const EDGE = SPACE.lg;
/** The sheet's padding: 16 above (its header row), 32 round the rest. */
const PAD_TOP = SPACE.lg;
const PAD = SPACE.xxl;
/** The first run's header row: the step, its marks, and "Skip setup". */
const HEADER = 32;

/**
 * A sheet's size in a window this size: as wide as asked, up to the window
 * less the edges, and the room its body has (`bodyHeight` at most, when
 * given) under the header and over the actions.
 */
export function sheetFit(
  win: Size,
  width: number,
  header: boolean,
  bodyHeight?: number,
): { width: number; height: number; body: { width: number; height: number } } {
  const sheetWidth = Math.min(width, win.width - 2 * EDGE);
  const headerHeight = header ? HEADER + SPACE.md : 0;
  // What the body may take: the window, less the edges, the border, the padding, the header and the actions.
  const room = Math.max(HEIGHT.row * 2, win.height - 2 * EDGE - 2 - PAD_TOP - PAD - headerHeight - HEIGHT.row - SPACE.md);
  return {
    width: sheetWidth,
    height: win.height - 2 * EDGE,
    body: { width: sheetWidth - 2 * PAD, height: bodyHeight === undefined ? room : Math.min(bodyHeight, room) },
  };
}

/**
 * A sheet over the whole window, on a scrim, never past it: at most the
 * window less 16 px a side. Its header and actions stay put and the body
 * between them scrolls when the window is short. The body is `bodyHeight`
 * tall when there's room (the first run keeps its steps one size), or as
 * tall as it is, up to what is left.
 */
function Sheet({
  width,
  header,
  footer,
  bodyHeight,
  children,
}: {
  width: number;
  header?: React.ReactNode;
  footer: React.ReactNode;
  bodyHeight?: number;
  children: (fit: { width: number; height: number }) => React.ReactNode;
}): React.ReactElement {
  const theme = useTheme();
  const [win, onLayout] = useSize();
  const chrome = useWindowChrome();
  const inset = chrome.controls ? Math.max(0, chrome.controls.y + chrome.controls.height + 8 - EDGE) : 0;
  const { width: sheetWidth, height, body: inner } = sheetFit({ ...win, height: win.height - inset }, width, header !== undefined, bodyHeight);
  return (
    <View
      occlude
      onLayout={onLayout}
      style={{ position: "absolute", paddingTop: inset, top: 0, left: 0, right: 0, bottom: 0, alignItems: "center", justifyContent: "center", backgroundColor: theme.scrim }}
    >
      <View
        accessibilityRole="dialog"
        style={{
          width: sheetWidth,
          maxHeight: height,
          paddingHorizontal: PAD,
          paddingBottom: PAD,
          paddingTop: PAD_TOP,
          borderRadius: RADIUS.sheet,
          backgroundColor: theme.panel,
          borderWidth: 1,
          borderColor: theme.popLine,
          shadow: SHADOW.sheet,
          gap: SPACE.md,
        }}
      >
        {header}
        <ScrollView style={bodyHeight === undefined ? { maxHeight: inner.height } : { height: inner.height }}>
          {children(inner)}
        </ScrollView>
        {footer}
      </View>
    </View>
  );
}

/** The engines as rows to pick from, none picked until one is pressed. */
function EngineList({
  engines,
  narrowRow,
  picked,
  onPick,
}: {
  engines: SearchEngine[];
  narrowRow?: number;
  picked: string | null;
  onPick: (engine: SearchEngine) => void;
}): React.ReactElement {
  const theme = useTheme();
  return (
    <View accessibilityRole="radiogroup" accessibilityLabel="Search engine" style={{
      flexDirection: narrowRow ? "row" : "column",
      flexWrap: narrowRow ? "wrap" : "nowrap",
      gap: SPACE.xs,
      padding: SPACE.xs,
      borderRadius: RADIUS.card,
      backgroundColor: theme.field,
    }}>
      {engines.map((engine) => {
        const on = engine.id === picked;
        return (
          <View
            key={engine.id}
            accessibilityRole="radio"
            accessibilityLabel={engine.name}
            accessibilityState={{ checked: on }}
            onPress={() => onPick(engine)}
            style={{
              flexDirection: "row",
              alignItems: "center",
              gap: narrowRow ? SPACE.sm : SPACE.md,
              width: narrowRow,
              height: narrowRow ? 32 : 44,
              paddingHorizontal: SPACE.sm,
              borderRadius: RADIUS.control,
              backgroundColor: on ? theme.panel : undefined,
              borderWidth: on ? 1.5 : 0,
              borderColor: theme.accent,
              hoverBackgroundColor: on ? undefined : theme.fieldHover,
            }}
          >
            <View style={{ width: 16, height: 16, flexShrink: 0, borderRadius: 8, borderWidth: on ? 5 : 1.5, borderColor: on ? theme.accent : theme.mute }} />
            {narrowRow ? null : <View style={{ width: 28, height: 28, flexShrink: 0, borderRadius: 8, alignItems: "center", justifyContent: "center", backgroundColor: theme.panel, borderWidth: 1, borderColor: theme.line }}>
              <Text style={{ fontSize: TYPE.row, fontWeight: "bold", color: theme.ink }}>{engine.name[0] ?? ""}</Text>
            </View>}
            <Text style={{ fontSize: TYPE.body, fontWeight: "medium", color: theme.ink }}>{engine.name}</Text>
          </View>
        );
      })}
    </View>
  );
}

/** A search waits for an engine (none was picked at first run): pick one and it goes. */
export function EngineAsk({ state, dispatch }: { state: BrowserState; dispatch: (action: Action) => void }): React.ReactElement | null {
  const theme = useTheme();
  const engines = useMemo(() => shuffledEngines(), []);
  const asked = state.askEngine;
  if (!asked) return null;
  return (
    <Sheet
      width={480}
      footer={
        <View style={{ flexDirection: "row", justifyContent: "flex-end" }}>
          <SheetButton label="Cancel" onPress={() => dispatch({ type: "cancelEngine" })} />
        </View>
      }
    >
      {() => (
        <View style={{ gap: SPACE.md }}>
          <Text style={{ fontSize: TYPE.sheet, fontFamily: "display", fontWeight: "bold", color: theme.ink }}>Pick a search engine</Text>
          <Text style={{ fontSize: TYPE.body, color: theme.mute }}>
            {`To search for “${asked.query}”. It's kept for every search after; change it any time in Settings › Search. Nobody paid to be here.`}
          </Text>
          <EngineList engines={engines} picked={null} onPick={(engine) => dispatch({ type: "pickEngine", engine: engine.id })} />
        </View>
      )}
    </Sheet>
  );
}

/** Below this inner width the theme choices stack, one row each. */
const STACK_THEMES = 480;
/** The steps' body, when the window has room for it. */
export const BODY = 400;

export function FirstRun({
  state,
  dispatch,
  platform,
}: {
  state: BrowserState;
  dispatch: (action: Action) => void;
  platform: Platform;
}): React.ReactElement | null {
  const theme = useTheme();
  const [step, setStep] = useState(0);
  const engines = useMemo(() => shuffledEngines(), []);
  if (!state.welcome) return null;
  const picked = state.prefs.search;
  const mascot = !state.prefs.classic;
  const blocked = step === 1 && picked === null;
  const next = (): void => setStep((s) => Math.min(STEPS - 1, s + 1));
  const done = (): void => dispatch({ type: "welcomed" });
  const go = ["Get started", "Continue", "Continue", "Start browsing"][step] ?? "Continue";
  const title = (text: string, size: number = 32) => (
    <Text style={{ fontSize: size, fontFamily: "display", fontWeight: "bold", color: theme.ink }}>{text}</Text>
  );
  const header = (
    <View style={{ flexDirection: "row", alignItems: "center", gap: SPACE.md, height: HEADER }}>
      <Text style={{ fontSize: TYPE.caption, fontWeight: "semibold", color: theme.mute }}>{`Step ${step + 1} of ${STEPS}`}</Text>
      <View style={{ flexDirection: "row", gap: SPACE.xs }}>
        {Array.from({ length: STEPS }, (_, i) => (
          // biome-ignore lint/suspicious/noArrayIndexKey: the steps are fixed
          <View key={i} style={{ width: 24, height: 4, borderRadius: 2, backgroundColor: i <= step ? theme.accentInk : theme.line }} />
        ))}
      </View>
      <View style={{ flex: 1 }} />
      {step < STEPS - 1 ? (
        <View
          accessibilityRole="button"
          accessibilityLabel="Skip setup"
          onPress={() => setStep(STEPS - 1)}
          style={{ height: 28, paddingHorizontal: SPACE.md, borderRadius: RADIUS.control, justifyContent: "center", hoverBackgroundColor: theme.fieldHover }}
        >
          <Text style={{ fontSize: TYPE.row, fontWeight: "semibold", color: theme.accentInk }}>Skip setup</Text>
        </View>
      ) : null}
    </View>
  );
  const footer = (
    <View style={{ flexDirection: "row", gap: SPACE.sm, alignItems: "center" }}>
      {step > 0 ? <SheetButton label="Back" onPress={() => setStep((s) => s - 1)} /> : null}
      <View style={{ flex: 1 }} />
      {/* Skips this step alone: search can wait, and appearance still comes. */}
      {blocked ? <SheetButton label="Choose later" onPress={next} /> : null}
      <SheetButton label={go} kind="primary" enabled={!blocked} onPress={step === STEPS - 1 ? done : next} />
    </View>
  );
  return (
    <Sheet width={640} bodyHeight={BODY} header={header} footer={footer}>
      {(fit) => {
        // Short windows: smaller art, so the words and choices keep their room.
        const roomy = fit.height >= 360;
        const compact = fit.height < 330;
        const stacked = fit.width < (compact ? 300 : STACK_THEMES);
        // Fit two choices per row, allowing for the sheet border and group padding.
        const narrowRow = compact && fit.width >= 330 ? Math.floor((fit.width - 2 - 3 * SPACE.xs) / 2) : undefined;
        return (
          <View style={{ minHeight: fit.height, justifyContent: "center", gap: SPACE.md }}>
            {step === 0 ? (
              <View style={{ alignItems: "center", gap: roomy ? SPACE.lg : SPACE.md }}>
                {mascot && fit.height >= 265 ? (
                  <Image
                    source={resolve(ASSETS, theme.dark ? "tostada-wave-dark.svg" : "tostada-wave-light.svg")}
                    style={{ width: roomy ? 160 : 96, height: roomy ? 160 : 96 }}
                  />
                ) : null}
                {title("Welcome to Toasti", roomy ? 44 : TYPE.page)}
                <View style={{ maxWidth: 460 }}>
                  <Text style={{ fontSize: TYPE.reading, color: theme.mute, textAlign: "center" }}>
                    {platform === "mac"
                      ? "Choose a search engine and a theme. You can change both later in Settings."
                      : "A browser that's part of your desktop: your own agents in plain sight, and nothing built in that talks behind your back."}
                  </Text>
                </View>
                {fit.height >= 265 ? <Text style={{ fontSize: TYPE.row, color: theme.mute }}>About a minute, and every step can be skipped.</Text> : null}
              </View>
            ) : step === 1 ? (
              <>
                {title("Pick a search engine", compact ? 24 : 32)}
                {compact ? null : <Text style={{ fontSize: TYPE.body, color: theme.mute }}>
                  {`The command bar (${shortcutLabel(platform, "L")}) searches with it. None is picked for you, the order is shuffled each time, and nobody paid to be here. Change it any time in Settings › Search.`}
                </Text>}
                <EngineList engines={engines} narrowRow={narrowRow} picked={picked} onPick={(engine) => dispatch({ type: "setPrefs", prefs: { search: engine.id } })} />
              </>
            ) : step === 2 ? (
              <>
                {title("Light or dark?", compact ? 24 : 32)}
                {compact ? null : <Text style={{ fontSize: TYPE.body, color: theme.mute }}>Sites that support it are told too. Change it any time in Settings › Appearance.</Text>}
                <View accessibilityRole="radiogroup" accessibilityLabel="Theme" style={{ flexDirection: stacked ? "column" : "row", gap: stacked ? SPACE.sm : SPACE.md }}>
                  {THEMES.map((option) => {
                    const on = state.theme === option.id;
                    return (
                      <View
                        key={option.id}
                        accessibilityRole="radio"
                        accessibilityLabel={option.label}
                        accessibilityState={{ checked: on }}
                        onPress={() => dispatch({ type: "setTheme", theme: option.id })}
                        style={{
                          flex: stacked ? undefined : 1,
                          height: compact ? 48 : stacked ? 56 : 96,
                          padding: SPACE.md,
                          gap: SPACE.xs,
                          justifyContent: stacked || compact ? "center" : "flex-end",
                          borderRadius: RADIUS.card,
                          backgroundColor: theme.field,
                          borderWidth: on ? 2 : 0,
                          borderColor: theme.accent,
                          hoverBackgroundColor: on ? undefined : theme.fieldHover,
                        }}
                      >
                        <Text style={{ fontSize: TYPE.body, fontWeight: "semibold", color: theme.ink }}>{option.label}</Text>
                        {compact ? null : <Text style={{ fontSize: TYPE.caption, color: theme.mute }}>{option.note}</Text>}
                      </View>
                    );
                  })}
                </View>
              </>
            ) : (
              <View style={{ alignItems: "center", gap: SPACE.md }}>
                {mascot && fit.height >= 265 ? <Image source={resolve(ASSETS, "tostada-sit.svg")} style={{ width: roomy ? 128 : 88, height: roomy ? 128 : 88 }} /> : null}
                {title("You're set")}
                <View style={{ maxWidth: 460 }}>
                  <Text style={{ fontSize: TYPE.body, color: theme.mute, textAlign: "center" }}>
                    {`${picked ? `Search uses ${engineOf(picked).name}.` : "Choose a search engine when you first search."} Press ${shortcutLabel(platform, "L")} to enter an address.`}
                  </Text>
                </View>
              </View>
            )}
          </View>
        );
      }}
    </Sheet>
  );
}
