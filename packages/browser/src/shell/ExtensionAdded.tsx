/** After an extension is added, or couldn't be: a card in the page's corner that says so, and where its button is. */
import { Text, View } from "@mirinjs/metal";
import type { GlassLook } from "../glass.ts";
import type { Action, BrowserState, Overlay } from "../state/types.ts";
import { SPACE, TYPE, useTheme } from "../theme.ts";
import { ExtensionIcon } from "./ExtensionsPage.tsx";
import { Button, Buttons } from "./sheet-parts.tsx";
import { cardCorner, Menu } from "./SpaceOverlays.tsx";

const CARD_WIDTH = 320;

export function ExtensionAdded({
  overlay,
  state,
  dispatch,
  look,
  size,
}: {
  overlay: Extract<Overlay, { kind: "extensionAdded" }>;
  state: BrowserState;
  dispatch: (action: Action) => void;
  look: GlassLook;
  size: { width: number; height: number };
}): React.ReactElement {
  const theme = useTheme();
  const { news } = overlay;
  const id = news.kind === "installed" ? news.id : "";
  const extension = state.extensions?.extensions.find((each) => each.id === id);
  const canRun = extension?.enabled === true && extension.action !== undefined;
  const title = news.kind === "installed" ? `“${news.name}” is added` : "The extension wasn’t added";
  const note = news.kind === "failed" ? news.message : canRun ? "Its button is in the site controls, beside the address." : "It works by itself on the pages it needs.";
  return (
    <Menu look={look} at={cardCorner(state, size, CARD_WIDTH)} label={title} width={CARD_WIDTH}>
      <View style={{ padding: 10, gap: SPACE.md }}>
        <View style={{ flexDirection: "row", alignItems: "center", gap: SPACE.md }}>
          <ExtensionIcon icon={extension?.icon ?? ""} size={32} />
          <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
            <Text style={{ fontSize: TYPE.body, fontWeight: "semibold", color: theme.ink }}>
              {title}
            </Text>
            <Text style={{ fontSize: TYPE.caption, color: theme.mute }}>{note}</Text>
          </View>
        </View>
        <Buttons>
          {canRun ? (
            <Button
              label="Open it"
              onPress={() => {
                dispatch({ type: "closeOverlay" });
                dispatch({ type: "runExtension", id });
              }}
            />
          ) : null}
          <Button label="Done" primary onPress={() => dispatch({ type: "closeOverlay" })} />
        </Buttons>
      </View>
    </Menu>
  );
}
