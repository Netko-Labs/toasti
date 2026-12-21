/**
 * The pinned sidebar's edge: dragged, it resizes the sidebar; far enough in, it hides it. A
 * double-click goes back to the automatic width. Tab reaches it, then the arrows move it.
 */
import { type KeyDownInfo, useHostProtocol, View } from "@mirinjs/metal";
import { useRef, useState } from "react";
import { draggedSidebar, MIN_SIDEBAR_WIDTH, widestSidebar } from "../state/sidebar-width.ts";
import type { Action, SidebarSide } from "../state/types.ts";
import { useTheme } from "../theme.ts";
import { type KeySlot, useGripKeys } from "./grip-keys.ts";

type Dispatch = (action: Action) => void;

/** Over the sidebar's padding, and over the page's edge. */
const REACH_IN = 8;
const REACH_OUT = 4;
const STEP = 10;
const STEP_BIG = 40;
const DOUBLE_CLICK_MS = 400;

/** What an arrow key adds to the width: towards the page is wider. */
export function widthKeyStep(side: SidebarSide, key: Pick<KeyDownInfo, "key" | "shift" | "ctrl" | "alt" | "meta">): number | null {
  if (key.ctrl || key.alt || key.meta) return null;
  const name = key.key.replace(/^arrow/, "");
  if (name !== "left" && name !== "right") return null;
  const wider = (name === "right") === (side === "left");
  return (wider ? 1 : -1) * (key.shift ? STEP_BIG : STEP);
}

export function SidebarGrip({
  width,
  windowWidth,
  side,
  dispatch,
  onDraft,
  keys,
}: {
  width: number;
  windowWidth: number;
  side: SidebarSide;
  dispatch: Dispatch;
  /** The width while the edge is dragged, null once it is let go. */
  onDraft: (width: number | null) => void;
  keys: KeySlot;
}): React.ReactElement {
  const theme = useTheme();
  const host = useHostProtocol();
  const [lit, setLit] = useState<"no" | "hover" | "drag" | "keys">("no");
  const drag = useRef<{ x: number; width: number; to: number; moved: boolean } | null>(null);
  const clicked = useRef(0);
  const set = (to: number): void => dispatch({ type: "setPrefs", prefs: { sidebarWidth: to } });
  const step = (by: number): void => {
    const to = draggedSidebar(Math.max(MIN_SIDEBAR_WIDTH, width + by), windowWidth);
    if (to !== "hide") set(to);
  };
  const takeKeys = useGripKeys(keys, (key) => {
    const by = widthKeyStep(side, key);
    if (by !== null) step(by);
    return by !== null;
  });
  const end = (): void => {
    drag.current = null;
    onDraft(null);
    setLit("no");
  };
  return (
    <View
      accessibilityRole="slider"
      accessibilityLabel="Resize the sidebar"
      accessibilityValue={{ min: MIN_SIDEBAR_WIDTH, max: widestSidebar(windowWidth), now: width, text: `${width} pixels` }}
      focusable
      // The page keeps the keyboard through a drag.
      {...(host?.keepsFocus ? { keepsFocus: true } : {})}
      onAccessibilityAction={(event) => step(event.action === "increment" ? STEP : -STEP)}
      onFocusChange={(event) => {
        takeKeys(event.focused);
        setLit(event.focused && event.visible ? "keys" : "no");
      }}
      onHoverChange={(on) => setLit((was) => (was === "drag" || was === "keys" ? was : on ? "hover" : "no"))}
      onPointer={(event) => {
        if (event.phase === "down") {
          drag.current = { x: event.x, width, to: width, moved: false };
          setLit("drag");
          return;
        }
        const from = drag.current;
        if (!from) return;
        if (event.phase === "move") {
          const by = side === "left" ? event.x - from.x : from.x - event.x;
          if (!from.moved && Math.abs(by) < 2) return;
          from.moved = true;
          const to = draggedSidebar(from.width + by, windowWidth);
          if (to === "hide") {
            end();
            dispatch({ type: "toggleSidebar" });
          } else if (to !== from.to) {
            from.to = to;
            onDraft(to);
          }
          return;
        }
        const again = !from.moved && Date.now() - clicked.current < DOUBLE_CLICK_MS;
        clicked.current = from.moved || again ? 0 : Date.now();
        if (from.moved) set(from.to);
        else if (again) dispatch({ type: "setPrefs", prefs: { sidebarWidth: null } });
        end();
      }}
      style={{
        position: "absolute",
        top: 0,
        bottom: 0,
        [side]: width - REACH_IN,
        width: REACH_IN + REACH_OUT,
        alignItems: "center",
        justifyContent: "center",
        cursor: "col-resize",
      }}
    >
      {lit === "no" ? null : (
        <View style={{ width: 3, height: 44, borderRadius: 2, backgroundColor: lit === "hover" ? theme.off : theme.accentInk }} />
      )}
    </View>
  );
}

/** Over the whole window while the edge is dragged: the page under the pointer neither hears it nor changes its shape. */
export function DragShield(): React.ReactElement {
  return <View occlude style={{ position: "absolute", top: 0, left: 0, right: 0, bottom: 0, cursor: "col-resize" }} />;
}
