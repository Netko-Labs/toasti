import type { ViewHandle } from "@mirinjs/metal";
import { useRef } from "react";
import type { Answer, SelectItem, ShellRequest } from "../bridge/protocol.ts";
import type { Size } from "../state/place.ts";
import { MenuFrame, useMenuFrame } from "./menu-hands.tsx";
import { Line, listHeight, Outside, Popup, Row } from "./popup-parts.tsx";

/**
 * A `<select>`'s options under the field (above it when only that fits), opened at the chosen one,
 * which is highlighted: the arrows, Home and End, typing an option's first letters, Enter and Space
 * work as in a page's own list (`menu-hands.tsx`).
 */
export function SelectList({ request, answer, bounds }: { request: Extract<ShellRequest, { type: "select" }>; answer: (a: Answer) => void; bounds: Size }) {
  const chosen = useRef<ViewHandle>(null);
  const dismiss = (): void => answer({ id: request.id });
  const frame = useMenuFrame({ close: dismiss });
  // A long list opens scrolled to its chosen option, once the host has laid it out.
  const shown = (): void => chosen.current?.scrollIntoView();
  const field = { x: request.x, y: request.y, width: request.width, height: request.height };
  return (
    <>
      <Outside onPress={dismiss} />
      <MenuFrame value={frame}>
        <Popup anchor={field} width={Math.max(request.width, 160)} height={listHeight(request.items)} bounds={bounds} role="listbox" onShown={shown}>
          {request.items.map((item: SelectItem, index) => {
            // biome-ignore lint/suspicious/noArrayIndexKey: options are by index
            if (item.kind === "separator") return <Line key={index} />;
            // biome-ignore lint/suspicious/noArrayIndexKey: options are by index
            if (item.kind === "group") return <Row key={index} label={item.label} muted />;
            return (
              <Row
                // biome-ignore lint/suspicious/noArrayIndexKey: options are by index
                key={index}
                label={item.label}
                role="option"
                enabled={item.enabled}
                checked={index === request.selected || item.checked}
                chosen={index === request.selected}
                {...(index === request.selected ? { rowRef: chosen } : {})}
                onPress={() => answer({ id: request.id, indices: [index] })}
              />
            );
          })}
        </Popup>
      </MenuFrame>
    </>
  );
}

