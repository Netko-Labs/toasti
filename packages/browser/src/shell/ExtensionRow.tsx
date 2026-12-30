/**
 * The pinned extensions, a quiet row of bare icons under the address (docs/decisions.md,
 * 2026-12-30). A press runs one on the shown page, and its icon stays lit while its popup is open
 * beside the row (`ExtensionPopup.tsx`); a right click opens its menu (`ExtensionMenus.tsx`); a
 * drag moves it. Past what a line holds, a `+N` opens the rest. With none pinned, no row.
 */
import { Text, View } from "@mirinjs/metal";
import { useContext, useEffect, useRef, useState } from "react";
import type { ExtensionInfo } from "../state/extensions.ts";
import { pinMoved, pinnedButtons } from "../state/extensions-page.ts";
import type { Action, BrowserState } from "../state/types.ts";
import { RADIUS, TYPE, useTheme } from "../theme.ts";
import type { Box, Geometry } from "./drag.ts";
import { ExtensionIcon } from "./ExtensionsPage.tsx";
import { HoverCards, useHoverTarget } from "./hover-card.ts";
import { Icon } from "./icons.tsx";
import { type OrderDrag, useOrderDrag } from "./order-drag.ts";
import { EXTENSION, extensionFit, extensionSlot } from "./sidebar-fit.ts";

type Dispatch = (action: Action) => void;

/** Puts the first icon under the address's own. */
const INSET = 3;

export function ExtensionRow({
  state,
  dispatch,
  width,
  geometry,
}: {
  state: BrowserState;
  dispatch: Dispatch;
  width: number;
  geometry: Geometry;
}): React.ReactElement | null {
  const theme = useTheme();
  const [isOpen, setOpen] = useState(false);
  const row = useRef<Box | null>(null);
  const pinned = state.prefs.pinnedExtensions;
  const buttons = pinnedButtons(state.extensions?.extensions ?? [], pinned);
  const fit = extensionFit(buttons.length, width - 2 * INSET);
  const hidden = buttons.length - fit.shown;
  const drag = useOrderDrag(
    buttons.map(({ id }) => id),
    (x, y) =>
      row.current && extensionSlot(x - row.current.x - INSET, y - row.current.y, isOpen ? buttons.length : fit.shown, fit),
    (id, before) => dispatch({ type: "setPrefs", prefs: { pinnedExtensions: pinMoved(pinned, id, before) } }),
  );
  // Chrome sends its extensions just after the start: their place is kept, so nothing under them moves.
  const isWaiting = !state.extensions && pinned.length > 0;
  if (buttons.length === 0 && !isWaiting) return null;
  const drawn = drag.order.flatMap((id) => {
    const extension = buttons.find((each) => each.id === id);
    return extension ? [<ExtensionButton key={id} extension={extension} isLit={state.extensionPopup === id} drag={drag} geometry={geometry} dispatch={dispatch} />] : [];
  });
  return (
    <View
      accessibilityLabel="Extensions"
      // From its first paint: the host says where a view is only as that changes.
      onLayout={(bounds) => {
        row.current = bounds;
      }}
      style={{ minHeight: EXTENSION.height, flexDirection: "row", flexWrap: "wrap", gap: EXTENSION.gap, paddingHorizontal: INSET }}
    >
      {drawn.slice(0, fit.shown)}
      {hidden > 0 ? (
        <View
          key="more"
          accessibilityRole="button"
          accessibilityLabel={isOpen ? "Hide the other extensions" : `${hidden} more ${hidden === 1 ? "extension" : "extensions"}`}
          accessibilityState={{ expanded: isOpen }}
          onPress={() => setOpen(!isOpen)}
          style={{ width: EXTENSION.width, height: EXTENSION.height, borderRadius: RADIUS.pill, alignItems: "center", justifyContent: "center", hoverBackgroundColor: theme.fieldHover }}
        >
          {isOpen ? (
            <Icon name="chevronDown" size={14} color={theme.ink} weight="bold" />
          ) : (
            <Text style={{ fontSize: TYPE.caption, fontWeight: "semibold", color: theme.mute }}>{`+${hidden}`}</Text>
          )}
        </View>
      ) : null}
      {isOpen ? drawn.slice(fit.shown) : null}
    </View>
  );
}

function ExtensionButton({
  extension,
  isLit,
  drag,
  geometry,
  dispatch,
}: {
  extension: ExtensionInfo;
  isLit: boolean;
  drag: OrderDrag;
  geometry: Geometry;
  dispatch: Dispatch;
}): React.ReactElement {
  const theme = useTheme();
  const { id } = extension;
  const name = extension.action?.title || extension.name || id;
  const hover = useHoverTarget(useContext(HoverCards), `extension:${id}`, drag.held ? null : { title: name, url: "" });
  useEffect(() => () => void geometry.extensions.delete(id), [geometry, id]);
  return (
    <View
      accessibilityRole="button"
      accessibilityLabel={name}
      accessibilityState={{ expanded: isLit }}
      onLayout={(bounds) => {
        geometry.extensions.set(id, bounds);
        hover.onLayout(bounds);
      }}
      onHoverChange={hover.onHoverChange}
      onPress={() => {
        if (drag.isClick()) dispatch({ type: "runExtension", id });
      }}
      onPointer={(event) => drag.onPointer(id, event)}
      onContextMenu={(event) => dispatch({ type: "openExtensionMenu", id, x: event.x, y: event.y, step: "button" })}
      style={{
        width: EXTENSION.width,
        height: EXTENSION.height,
        flexShrink: 0,
        borderRadius: RADIUS.pill,
        alignItems: "center",
        justifyContent: "center",
        opacity: drag.held === id ? 0.5 : 1,
        backgroundColor: isLit ? theme.accentWash : undefined,
        hoverBackgroundColor: isLit ? undefined : theme.fieldHover,
      }}
    >
      <ExtensionIcon icon={extension.icon} size={18} />
    </View>
  );
}
