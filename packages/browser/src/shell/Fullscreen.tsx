/**
 * A page's fullscreen in the shell (`exclusive.ts`): what Chrome says has
 * the window, and the hint over the page's top edge that says how to leave.
 */
import { Text, View } from "@mirinjs/metal";
import { useEffect, useState } from "react";
import type { Engine } from "../bridge/engine.ts";
import type { ExclusiveAccess } from "../bridge/protocol.ts";
import type { GlassLook } from "../glass.ts";
import { RADIUS, SHADOW, SPACE, TYPE, useTheme } from "../theme.ts";
import { HINT_MS, leaveHint, NO_ACCESS } from "./exclusive.ts";
import { GlassTint } from "./parts.tsx";

/** What has the window to itself now; "none" without Chrome. */
export function useExclusiveAccess(engine: Engine | null | undefined): ExclusiveAccess {
  const [access, setAccess] = useState<ExclusiveAccess>(NO_ACCESS);
  useEffect(
    () =>
      engine?.onExclusiveAccess((next) =>
        setAccess((now) => (now.kind === next.kind && now.origin === next.origin ? now : next)),
      ),
    [engine],
  );
  return access;
}

/** Says how to leave for a few seconds after fullscreen or a lock begins. */
export function LeaveHint({ access, look }: { access: ExclusiveAccess; look: GlassLook }): React.ReactElement | null {
  const theme = useTheme();
  const words = leaveHint(access);
  const [shown, setShown] = useState<string | null>(null);
  useEffect(() => {
    setShown(words);
    if (!words) return;
    const timer = setTimeout(() => setShown(null), HINT_MS);
    return () => clearTimeout(timer);
  }, [words]);
  if (!shown) return null;
  return (
    <View
      style={{ position: "absolute", top: SPACE.lg, left: 0, right: 0, alignItems: "center" }}
      accessibilityRole="alert"
      accessibilityLabel={shown}
    >
      <View
        material={look.material}
        materialTint={look.materialTint}
        style={{
          paddingLeft: SPACE.lg,
          paddingRight: SPACE.lg,
          paddingTop: SPACE.sm,
          paddingBottom: SPACE.sm,
          backgroundColor: theme.panel,
          borderRadius: RADIUS.card,
          borderWidth: 1,
          borderColor: theme.popLine,
          shadow: SHADOW.pop,
        }}
      >
        <GlassTint color={look.tint} radius={RADIUS.card - 1} />
        <Text style={{ fontSize: TYPE.body, color: theme.ink }}>{shown}</Text>
      </View>
    </View>
  );
}
