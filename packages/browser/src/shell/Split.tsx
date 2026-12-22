/**
 * Split view, drawn (the high-fidelity screens' `Split` and `SplitLight`, `tasks/hifi`): the ring
 * and small toolbar of the pane with the keys, and the handles between panes that resize them by
 * drag or by keys. Where each page goes is `state/split.ts`'s; what each does is an action.
 */
import { type KeyDownInfo, View } from "@mirinjs/metal";
import { useEffect, useRef } from "react";
import { nextPage, type SplitHandle, type SplitLayout } from "../state/split.ts";
import type { Action } from "../state/types.ts";
import { RADIUS, SHADOW, useTheme } from "../theme.ts";
import { Icon, type IconName } from "./icons.tsx";

type Dispatch = (action: Action) => void;

/** A pane's corners, smaller than a lone page's card (the mockup's 14). */
export const PANE_RADIUS = RADIUS.frame;

/** How far a key moves a handle: a twentieth of its row or column, ⇧ a fifth. */
export const HANDLE_STEP = 0.05;
const HANDLE_STEP_BIG = 0.2;

/** The keys a handle takes while it has the keyboard: the arrows along it, ⇧ for a bigger step. */
export function handleKeyStep(dir: "row" | "column", key: { key: string; shift: boolean; ctrl: boolean; alt: boolean; meta: boolean }): number | null {
  if (key.ctrl || key.alt || key.meta) return null;
  const back = dir === "row" ? "left" : "up";
  const on = dir === "row" ? "right" : "down";
  const step = key.shift ? HANDLE_STEP_BIG : HANDLE_STEP;
  return key.key === back ? -step : key.key === on ? step : null;
}

/**
 * The pane with the keys: a ring in the accent round it (while the split shows), and its
 * toolbar at its top right: swap with the next pane, give it the whole page (or bring the split
 * back), close it.
 */
export function PaneChrome({
  page,
  layout,
  label,
  ring,
  dispatch,
  onClose,
}: {
  /** The layout's name for the page (`MAIN` or a pane's tab). */
  page: string;
  layout: SplitLayout;
  /** The page's title, for the buttons' labels. */
  label: string;
  ring: boolean;
  dispatch: Dispatch;
  onClose: () => void;
}): React.ReactElement {
  const theme = useTheme();
  const whole = layout.whole !== undefined;
  const next = whole ? null : nextPage(layout, page);
  return (
    <>
      {ring ? (
        <View
          style={{
            position: "absolute",
            left: 0,
            top: 0,
            right: 0,
            bottom: 0,
            borderRadius: PANE_RADIUS,
            borderWidth: 2,
            borderColor: theme.accentInk,
          }}
        />
      ) : null}
      <View
        accessibilityRole="toolbar"
        accessibilityLabel={`${label}: pane`}
        occlude
        style={{
          position: "absolute",
          top: 8,
          right: 8,
          height: 30,
          flexDirection: "row",
          alignItems: "center",
          gap: 1,
          paddingHorizontal: 3,
          borderRadius: RADIUS.pill,
          backgroundColor: theme.panel,
          borderWidth: 1,
          borderColor: theme.popLine,
          shadow: SHADOW.pop,
        }}
      >
        {next !== null ? (
          <SmallButton icon="arrows-left-right" label="Swap with the next pane" onPress={() => dispatch({ type: "swapPages", a: page, b: next })} />
        ) : null}
        <SmallButton
          icon={whole ? "arrows-in" : "arrows-out"}
          label={whole ? "Back to the split" : "Give this pane the whole page"}
          onPress={() => dispatch({ type: "wholePage", page: whole ? null : page })}
        />
        <SmallButton icon="close" label="Close this pane" onPress={onClose} />
      </View>
    </>
  );
}

function SmallButton({ icon, label, onPress }: { icon: IconName; label: string; onPress: () => void }): React.ReactElement {
  const theme = useTheme();
  return (
    <View
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      style={{ width: 24, height: 24, flexShrink: 0, borderRadius: RADIUS.pill, alignItems: "center", justifyContent: "center", hoverBackgroundColor: theme.fieldHover }}
    >
      <Icon name={icon} size={13} color={theme.mute} />
    </View>
  );
}

/**
 * A handle between two parts of a row (a bar standing up) or a column (a bar lying down), in the
 * gap between them: dragged, it resizes them; with the keyboard (Tab reaches it), the arrows along
 * it do, through `keys`, which the window's keys ask first.
 */
export function SplitGrip({
  handle,
  dispatch,
  keys,
}: {
  handle: SplitHandle;
  dispatch: Dispatch;
  keys?: { current: ((key: KeyDownInfo) => boolean) | null };
}): React.ReactElement {
  const theme = useTheme();
  const last = useRef<{ x: number; y: number } | null>(null);
  const row = handle.dir === "row";
  const resize = (by: number): void => {
    if (by !== 0 && handle.span > 0) dispatch({ type: "resizeSplit", path: handle.path, index: handle.index, by });
  };
  // The arrows go to this handle while it has the keyboard, through the latest handle (a drag or a
  // key moves it, and its span with it), and never after it is gone (an unsplit takes it away).
  const latest = useRef(handle);
  latest.current = handle;
  const mine = useRef<((key: KeyDownInfo) => boolean) | null>(null);
  useEffect(
    () => () => {
      if (keys && keys.current === mine.current) keys.current = null;
    },
    [keys],
  );
  // A wider target than the gap it sits in: 6 px over each page's edge.
  const reach = 6;
  return (
    <View
      accessibilityRole="slider"
      accessibilityLabel={row ? "Resize the panes side by side" : "Resize the panes one over the other"}
      focusable
      onAccessibilityAction={(event) => resize(event.action === "increment" ? HANDLE_STEP : -HANDLE_STEP)}
      onFocusChange={(event) => {
        if (!keys) return;
        if (event.focused) {
          mine.current = (key) => {
            const { dir, span, path, index } = latest.current;
            const step = handleKeyStep(dir, key);
            if (step === null) return false;
            if (span > 0) dispatch({ type: "resizeSplit", path, index, by: step });
            return true;
          };
          keys.current = mine.current;
        } else if (keys.current === mine.current) keys.current = null;
      }}
      onPointer={(event) => {
        if (event.phase === "down") {
          last.current = { x: event.x, y: event.y };
          return;
        }
        const from = last.current;
        if (!from) return;
        if (event.phase === "move") {
          const moved = row ? event.x - from.x : event.y - from.y;
          if (moved === 0) return;
          last.current = { x: event.x, y: event.y };
          resize(moved / handle.span);
          return;
        }
        last.current = null;
      }}
      style={{
        position: "absolute",
        left: row ? handle.x - reach : handle.x,
        top: row ? handle.y : handle.y - reach,
        width: row ? handle.width + 2 * reach : handle.width,
        height: row ? handle.height : handle.height + 2 * reach,
        alignItems: "center",
        justifyContent: "center",
        borderRadius: RADIUS.pill,
        cursor: row ? "col-resize" : "row-resize",
      }}
    >
      <View style={{ width: row ? 4 : 36, height: row ? 36 : 4, borderRadius: 2, backgroundColor: theme.off }} />
    </View>
  );
}
