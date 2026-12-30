/**
 * An extension's popup on macOS (docs/browser.md, "Extensions on the Mac"): its page in a card
 * beside its button in the sidebar, as large as the extension makes it. A press outside closes it
 * (on another extension's button, it opens that one's instead), and so does the shell opening
 * something of its own; Escape is the popup's page's.
 */
import { Embed, type EmbedHandle, View } from "@mirinjs/metal";
import { useEffect, useRef, useState } from "react";
import type { Engine } from "../bridge/engine.ts";
import type { ExtensionPopup } from "../state/extensions.ts";
import { popupCorner } from "../state/extensions-page.ts";
import type { Box } from "../state/popups.ts";
import type { Action } from "../state/types.ts";
import { RADIUS, SHADOW, useTheme } from "../theme.ts";
import { boxAt } from "./drag.ts";

/** How long another extension's popup may take to come once its button was pressed: some have none. */
const SWAP_MS = 1000;

const fill = { position: "absolute", top: 0, left: 0, right: 0, bottom: 0 } as const;

export function ExtensionPopupLayer({
  engine,
  area,
  side,
  buttons,
  isCovered,
  passKeys,
  dispatch,
  onClosed,
}: {
  engine: Engine | undefined;
  /** The page area the sidebar leaves, in window pixels. */
  area: Box | null;
  side: "left" | "right";
  /** Where the sidebar drew the extensions' buttons (`Geometry`). */
  buttons: ReadonlyMap<string, Box>;
  /** The shell shows something of its own over the window. */
  isCovered: boolean;
  passKeys?: readonly string[];
  dispatch: (action: Action) => void;
  /** The page it was over gets the keys back. */
  onClosed: (tab: number) => void;
}): React.ReactElement | null {
  const theme = useTheme();
  const [popup, setPopup] = useState<ExtensionPopup | null>(null);
  // The extension pressed while another's popup was open: that one closes before its own comes.
  const [coming, setComing] = useState<string | null>(null);
  const embed = useRef<EmbedHandle>(null);
  const covered = useRef(isCovered);
  covered.current = isCovered;
  useEffect(() => {
    let over: number | undefined;
    return engine?.onPopup?.((next) => {
      setPopup(next);
      if (next) setComing((was) => (was === next.extension ? null : was));
      if (next) over = next.tab;
      // What covered it has the keys now.
      else if (over !== undefined && !covered.current) onClosed(over);
    });
  }, [engine, onClosed]);
  const isOpen = popup !== null;
  useEffect(() => {
    if (coming === null) return;
    const none = setTimeout(() => setComing(null), SWAP_MS);
    return () => clearTimeout(none);
  }, [coming]);
  const extension = coming ?? popup?.extension ?? null;
  // Its button is lit, and a peeking sidebar stays out while it is open.
  useEffect(() => {
    dispatch({ type: "extensionPopup", id: extension });
  }, [dispatch, extension]);
  const pressed = useRef<{ x: number; y: number } | null>(null);
  useEffect(() => {
    if (!isOpen) return;
    embed.current?.focus();
    // The host gives an embed the keys only once it is laid out (`Page.tsx`).
    const again = setTimeout(() => embed.current?.focus(), 150);
    return () => clearTimeout(again);
  }, [isOpen]);
  useEffect(() => {
    if (isOpen && isCovered) engine?.send({ type: "popupClose" });
  }, [engine, isOpen, isCovered]);
  if (!popup || !area || !engine?.popupSocket) return null;
  const pressOutside = (): void => {
    const other = pressed.current && boxAt(buttons, pressed.current.x, pressed.current.y);
    pressed.current = null;
    if (other && other !== popup.extension) {
      setComing(other);
      dispatch({ type: "runExtension", id: other });
    } else engine.send({ type: "popupClose" });
  };
  // A line around it, or a black popup on a black page has no edge.
  const card = { width: popup.width + 2, height: popup.height + 2 };
  return (
    <View style={fill}>
      <View
        accessibilityLabel="Close the extension"
        occlude
        onPointer={(event) => {
          if (event.phase === "down") pressed.current = { x: event.x, y: event.y };
        }}
        onPress={pressOutside}
        style={fill}
      />
      <View
        occlude
        style={{
          position: "absolute",
          ...popupCorner(area, card, side, buttons.get(popup.extension)?.y),
          ...card,
          borderRadius: RADIUS.menu,
          borderWidth: 1,
          borderColor: theme.popLine,
          backgroundColor: theme.panel,
          shadow: SHADOW.pop,
        }}
      >
        <Embed ref={embed} socket={engine.popupSocket} {...(passKeys ? { passKeys } : {})} style={{ flex: 1, borderRadius: RADIUS.menu - 1 }} />
      </View>
    </View>
  );
}
