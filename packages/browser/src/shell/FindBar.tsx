/**
 * Find in page (❖F): a small bar over the page's top right edge, in the
 * raised surfaces' frost (the command bar's). Typing finds as it goes;
 * Enter and ❖G go to the next match, ❖⇧G to the previous; Escape closes it.
 * Chrome finds and counts (`state/find.ts`, the bridge's `find`).
 */
import { Text, TextInput, View } from "@mirinjs/metal";
import type { GlassLook } from "../glass.ts";
import { findLabel } from "../state/find.ts";
import type { Action, FindState } from "../state/types.ts";
import { HEIGHT, RADIUS, SHADOW, SPACE, TYPE, useTheme } from "../theme.ts";
import { GlassTint, IconButton } from "./parts.tsx";
import { useFieldKeys } from "./field-keys.ts";

export const FIND_WIDTH = 340;

export function FindBar({
  find,
  dispatch,
  look,
}: {
  find: FindState;
  dispatch: (action: Action) => void;
  look: GlassLook;
}): React.ReactElement {
  const theme = useTheme();
  const fieldKeys = useFieldKeys();
  const label = findLabel(find);
  const stepping = find.query !== "" && find.matches > 0;
  return (
    <View
      accessibilityRole="search"
      accessibilityLabel="Find in page"
      material={look.material}
      materialTint={look.materialTint}
      style={{
        width: FIND_WIDTH,
        flexDirection: "row",
        alignItems: "center",
        gap: SPACE.xs,
        paddingLeft: SPACE.md,
        paddingRight: SPACE.xs,
        height: HEIGHT.large,
        backgroundColor: theme.panel,
        borderRadius: RADIUS.card,
        borderWidth: 1,
        borderColor: theme.popLine,
        shadow: SHADOW.pop,
      }}
    >
      <GlassTint color={look.tint} radius={RADIUS.card - 1} />
      <TextInput
        // ❖F again while open gives the field the keys back.
        key={find.focus}
        value={find.query}
        autoFocus
        placeholder="Find in page"
        onChangeText={(text) => dispatch({ type: "findQuery", text })}
        onSubmitEditing={() => dispatch({ type: "findStep", by: 1 })}
        onKeyPress={fieldKeys}
        style={{
          flex: 1,
          height: HEIGHT.small,
          fontSize: TYPE.body,
          color: theme.ink,
          placeholderColor: theme.mute,
          backgroundColor: "transparent",
          borderColor: "transparent",
          focusBorderColor: "transparent",
        }}
      />
      {label ? <Text style={{ fontSize: TYPE.caption, color: theme.mute }}>{label}</Text> : null}
      <IconButton
        icon="up"
        label="Previous match"
        enabled={stepping}
        onPress={() => dispatch({ type: "findStep", by: -1 })}
      />
      <IconButton icon="down" label="Next match" enabled={stepping} onPress={() => dispatch({ type: "findStep", by: 1 })} />
      <IconButton icon="close" label="Close find" onPress={() => dispatch({ type: "closeFind" })} />
    </View>
  );
}
