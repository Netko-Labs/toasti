import { Text, TextInput, View } from "@mirinjs/metal";
import { useState } from "react";
import { tintChoices } from "../glass.ts";
import { PALETTE, SPACE_PALETTE } from "../palette.ts";
import type { SpaceAppearance, SpaceDraft } from "../state/types.ts";
import { RADIUS, SPACE, TYPE, useTheme } from "../theme.ts";
import { AutoTintDot, ColourDot } from "./ColourDot.tsx";
import { useFieldKeys } from "./field-keys.ts";

interface Choice {
  id: string;
  name: string;
  hex: string;
}

/** Only complete hex colours reach the draft, so partial input never paints the window. */
function ColourRow({ title, choices, value, onPick, onReset, inherited, auto }: {
  title: string;
  choices: readonly Choice[];
  value: string;
  onPick: (color: string) => void;
  onReset?: () => void;
  inherited?: boolean;
  auto?: boolean;
}): React.ReactElement {
  const theme = useTheme();
  const fieldKeys = useFieldKeys();
  const [text, setText] = useState<string | null>(null);
  const custom = value.startsWith("#");
  const picked = choices.find((item) => item.id === value);
  return (
    <View style={{ gap: SPACE.sm }}>
      <View style={{ flexDirection: "row", alignItems: "center", gap: SPACE.sm }}>
        <View style={{ flex: 1 }}>
          <Text style={{ fontSize: TYPE.row, fontWeight: "semibold", color: theme.ink }}>{title}</Text>
        </View>
        {auto ? <AutoTintDot on={value === "auto"} onPress={() => { setText(null); onPick("auto"); }} /> : null}
        {onReset ? (
          <View
            accessibilityRole="button"
            accessibilityLabel={`Use default ${title.toLowerCase()}`}
            accessibilityState={{ disabled: inherited }}
            onPress={inherited ? undefined : () => { setText(null); onReset(); }}
            style={{ paddingHorizontal: SPACE.sm, paddingVertical: 6, borderRadius: RADIUS.pill, hoverBackgroundColor: inherited ? undefined : theme.panelHover }}
          >
            <Text style={{ fontSize: TYPE.caption, color: inherited ? theme.mute : theme.accentInk }}>
              {inherited ? "Default" : "Use default"}
            </Text>
          </View>
        ) : null}
        <TextInput
          value={text ?? (custom ? value : "")}
          placeholder={picked?.hex ?? "#RRGGBB"}
          accessibilityLabel={`Custom ${title.toLowerCase()}`}
          onKeyPress={fieldKeys}
          onChangeText={(input) => {
            setText(input);
            const raw = input.trim().replace(/^#/, "");
            if (/^[0-9a-f]{6}$/i.test(raw)) onPick(`#${raw.toUpperCase()}`);
          }}
          style={{
            width: 96, height: 28, fontSize: TYPE.row, paddingLeft: SPACE.md, paddingRight: SPACE.sm,
            color: theme.ink, placeholderColor: theme.mute, backgroundColor: theme.panelHover,
            borderRadius: RADIUS.pill, borderColor: custom ? theme.ink : "#00000000", focusBorderColor: theme.focus,
          }}
        />
      </View>
      <View accessibilityRole="radiogroup" accessibilityLabel={title} style={{ flexDirection: "row", justifyContent: "space-between" }}>
        {choices.map((item) => (
          <ColourDot
            key={item.id}
            size={22}
            name={`${title} · ${item.name}`}
            on={value === item.id}
            hex={item.hex}
            radio
            onPress={() => { setText(null); onPick(item.id); }}
          />
        ))}
      </View>
    </View>
  );
}

export function SpaceColours({ draft, change, defaults }: {
  draft: SpaceDraft;
  change: (part: Partial<SpaceDraft>) => void;
  defaults: Required<SpaceAppearance>;
}): React.ReactElement {
  const theme = useTheme();
  const tone = theme.dark ? "dark" : "light";
  const glass = draft.glass ?? defaults.glass;
  return (
    <View style={{ gap: SPACE.lg, paddingVertical: SPACE.sm }}>
      <ColourRow
        title="Icon colour"
        choices={SPACE_PALETTE.map((entry) => ({ ...entry, hex: entry[tone] }))}
        value={draft.color}
        onPick={(color) => change({ color })}
      />
      <View style={{ height: 1, backgroundColor: theme.line }} />
      <ColourRow
        title="Accent"
        choices={PALETTE.map((entry) => ({ ...entry, hex: theme.dark ? entry.dark : entry.control }))}
        value={draft.accent ?? defaults.accent}
        inherited={draft.accent === undefined}
        onPick={(accent) => change({ accent })}
        onReset={() => change({ accent: undefined })}
      />
      <View style={{ height: 1, backgroundColor: theme.line }} />
      <ColourRow
        title="Sidebar"
        auto
        choices={tintChoices(theme.dark)}
        value={glass.tint}
        inherited={draft.glass === undefined}
        onPick={(tint) => change({ glass: { ...glass, tint, blend: undefined } })}
        onReset={() => change({ glass: undefined })}
      />
    </View>
  );
}
