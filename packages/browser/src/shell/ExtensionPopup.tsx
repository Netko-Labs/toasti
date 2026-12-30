/**
 * An extension's popup on macOS (docs/browser.md, "Extensions on the Mac"): its page in a card at
 * the page area's corner beside the address, as large as the extension makes it. A press outside
 * closes it, and so does the shell opening something of its own; Escape is the popup's page's.
 */
import { Embed, type EmbedHandle, View } from "@mirinjs/metal";
import { useEffect, useRef, useState } from "react";
import type { Engine } from "../bridge/engine.ts";
import type { ExtensionPopup } from "../state/extensions.ts";
import { popupCorner } from "../state/extensions-page.ts";
import type { Box } from "../state/popups.ts";
import { RADIUS, SHADOW, useTheme } from "../theme.ts";

const fill = { position: "absolute", top: 0, left: 0, right: 0, bottom: 0 } as const;

export function ExtensionPopupLayer({
  engine,
  area,
  side,
  isCovered,
  passKeys,
  onClosed,
}: {
  engine: Engine | undefined;
  /** The page area, in window pixels. */
  area: Box | null;
  /** The sidebar's side: the address is there. */
  side: "left" | "right";
  /** The shell shows something of its own over the window. */
  isCovered: boolean;
  passKeys?: readonly string[];
  /** The page it was over gets the keys back. */
  onClosed: (tab: number) => void;
}): React.ReactElement | null {
  const theme = useTheme();
  const [popup, setPopup] = useState<ExtensionPopup | null>(null);
  const embed = useRef<EmbedHandle>(null);
  const covered = useRef(isCovered);
  covered.current = isCovered;
  useEffect(() => {
    let over: number | undefined;
    return engine?.onPopup?.((next) => {
      setPopup(next);
      if (next) over = next.tab;
      // What covered it has the keys now.
      else if (over !== undefined && !covered.current) onClosed(over);
    });
  }, [engine, onClosed]);
  const isOpen = popup !== null;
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
  return (
    <View style={fill}>
      <View accessibilityLabel="Close the extension" occlude onPress={() => engine.send({ type: "popupClose" })} style={fill} />
      <View
        occlude
        style={{
          position: "absolute",
          ...popupCorner(area, popup, side),
          width: popup.width,
          height: popup.height,
          borderRadius: RADIUS.menu,
          backgroundColor: theme.panel,
          shadow: SHADOW.pop,
        }}
      >
        <Embed ref={embed} socket={engine.popupSocket} {...(passKeys ? { passKeys } : {})} style={{ flex: 1, borderRadius: RADIUS.menu }} />
      </View>
    </View>
  );
}
