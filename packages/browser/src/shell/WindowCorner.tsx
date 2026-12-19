/** Windows keeps its native caption buttons out of the sidebar, even in Zen. */
import { useHideWindowControls, useWindowChrome, useWindowControlsOrigin, View } from "@mirinjs/metal";
import { useEffect, useState } from "react";
import { RADIUS, SHADOW, SPACE, useTheme } from "../theme.ts";
import { LIGHTS_LEFT, LIGHTS_RIGHT } from "./lights.ts";

/** Only this much of the corner opens the controls. No clicks are taken here. */
export const CORNER = { width: 28, height: 10 };
const LINGER_MS = 320;

export function WindowCorner({ enabled, width }: { enabled: boolean; width: number }): React.ReactElement | null {
  const theme = useTheme();
  const chrome = useWindowChrome();
  const area = chrome.titleBar === "unified" && chrome.movable ? chrome.controls : null;
  const [state, setState] = useState<"hidden" | "shown" | "leaving">("hidden");
  // Mirin includes unequal margins in its reported area. Centre the buttons
  // inside the pill and keep its right margin equal to its top margin.
  const span = (area?.width ?? 0) + LIGHTS_LEFT - LIGHTS_RIGHT;
  const available = enabled && area !== null && width >= span;
  const shown = available && state !== "hidden";
  useWindowControlsOrigin(area && width >= span ? { x: width - span, y: 0 } : null);
  useHideWindowControls(!shown);
  useEffect(() => {
    // A maximize or restore can move the entire corner out from under
    // a stationary pointer without a final move in the new window.
    setState("hidden");
  }, [available, width]);
  useEffect(() => {
    if (state !== "leaving") return;
    const timer = setTimeout(() => setState("hidden"), LINGER_MS);
    return () => clearTimeout(timer);
  }, [state]);

  if (!available) return null;
  if (!shown) {
    return (
      <View
        style={{ position: "absolute", right: 0, top: 0, ...CORNER }}
        onHoverChange={(inside) => {
          if (inside) setState("shown");
        }}
      />
    );
  }
  // The native buttons take hover themselves. Listen for window moves
  // only while open. The padding lets the pointer travel from the corner
  // to the buttons without also opening Zen's address or a right sidebar.
  return (
    <View
      occlude
      pointerHover
      onPointer={({ phase, x, y }) => {
        if (phase !== "hover") return;
        const inside = x >= width - span && x < width && y >= 0 && y < area.height;
        setState(inside ? "shown" : "leaving");
      }}
      style={{ position: "absolute", top: 0, right: 0, width: span, height: area.height, padding: SPACE.sm }}
    >
      <View
        style={{
          flex: 1,
          backgroundColor: theme.panel,
          borderRadius: RADIUS.pill,
          borderWidth: 1,
          borderColor: theme.popLine,
          shadow: SHADOW.pop,
        }}
      />
    </View>
  );
}
