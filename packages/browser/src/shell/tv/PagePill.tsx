/**
 * On a page the remote is a pointer, and the page has the screen: the menu comes from a pill the
 * pointer brings by reaching the window's top edge, as Zen mode's address does (`Zen.tsx`). A
 * press on the pill opens the menu, and so does a press on the strip at the edge, where a pointer
 * pushed up comes to rest (a Dashi TV keeps no border there to resize the window by, Dashi's D1726;
 * the strip is taller than that border all the same). A keyboard's F10 opens it too (`state/tv.ts`).
 */
import { Text, View } from "@mirinjs/metal";
import { useEffect, useRef, useState } from "react";
import { RADIUS, SHADOW, useTheme } from "../../theme.ts";
import { TV_PILL_SIZE, TV_SPACE, TV_TYPE } from "../../theme-tv.ts";
import { Icon } from "../icons.tsx";
import { usePt } from "./scale.tsx";

export function TvPagePill({ onMenu }: { onMenu: () => void }): React.ReactElement {
  const theme = useTheme();
  const pt = usePt();
  const [shown, setShown] = useState(false);
  const away = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => void (away.current && clearTimeout(away.current)), []);
  const hover = (inside: boolean): void => {
    if (away.current) clearTimeout(away.current);
    away.current = null;
    if (inside) setShown(true);
    else away.current = setTimeout(() => setShown(false), TV_PILL_SIZE.lingerMs);
  };
  const open = (): void => {
    setShown(false);
    onMenu();
  };
  return (
    <>
      <View accessibilityRole="button" accessibilityLabel="Show the menu" occlude onHoverChange={hover} onPress={open} style={{ position: "absolute", top: 0, left: 0, right: 0, height: pt(TV_PILL_SIZE.edge) }} />
      {shown ? (
        <View style={{ position: "absolute", top: pt(TV_PILL_SIZE.top), left: 0, right: 0, alignItems: "center" }}>
          <View
            occlude
            accessibilityRole="button"
            accessibilityLabel="Menu"
            onHoverChange={hover}
            onPress={open}
            style={{
              height: pt(TV_PILL_SIZE.height),
              flexDirection: "row",
              alignItems: "center",
              gap: pt(TV_SPACE.sm),
              paddingHorizontal: pt(TV_SPACE.lg),
              borderRadius: RADIUS.pill,
              backgroundColor: theme.panel,
              hoverBackgroundColor: theme.panelHover,
              borderWidth: 1,
              borderColor: theme.popLine,
              shadow: SHADOW.pop,
            }}
          >
            <Icon name="more" size={pt(TV_PILL_SIZE.icon)} color={theme.ink} weight="bold" />
            <Text numberOfLines={1} style={{ fontSize: pt(TV_TYPE.label), fontWeight: "semibold", color: theme.ink }}>
              Menu
            </Text>
          </View>
        </View>
      ) : null}
    </>
  );
}
