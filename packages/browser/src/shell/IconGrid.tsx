import { Text, TextInput, View } from "@mirinjs/metal";
import { useState } from "react";
import { searchSpaceIcons, type SpaceIcon } from "../state/space-icons.ts";
import { SPACE, TYPE, useTheme } from "../theme.ts";
import { useFieldKeys } from "./field-keys.ts";
import { Icon } from "./icons.tsx";

/** The grid: eight across, five rows; the search reaches the rest. */
const COLUMNS = 8;
const SHOWN = COLUMNS * 5;
const CELL = 38;
/** A grid slot: the sheet's inside (356 less its padding and border) in eight. */
const SLOT = 40;

/** The icons the grid shows: the search's answers, with the one picked first when it would be left out. */
export function gridIcons(query: string, picked: SpaceIcon | null): SpaceIcon[] {
  const found = searchSpaceIcons(query);
  const shown = found.slice(0, SHOWN);
  if (query.trim() === "" && picked !== null && !shown.includes(picked)) return [picked, ...shown.slice(0, SHOWN - 1)];
  return shown;
}

/** Shared by the Space and folder editors. The query stays local to this picker. */
export function IconGrid({ icon, ink, previewInk, onPick }: {
  icon: SpaceIcon | null;
  ink: string;
  previewInk: string;
  onPick: (icon: SpaceIcon) => void;
}): React.ReactElement {
  const theme = useTheme();
  const fieldKeys = useFieldKeys();
  const [query, setQuery] = useState("");
  const icons = gridIcons(query, icon);
  return (
    <View style={{ gap: SPACE.sm }}>
      <Label text="Icon">
        <View style={{ flexDirection: "row", alignItems: "center", height: 26, width: 132, paddingLeft: SPACE.sm, gap: 6, borderRadius: 13, backgroundColor: theme.panelHover }}>
          <Icon name="search" size={13} color={theme.mute} />
          <TextInput
            value={query}
            accessibilityLabel="Search icons"
            placeholder="Search icons"
            onChangeText={setQuery}
            onKeyPress={fieldKeys}
            style={{ flex: 1, height: 26, fontSize: TYPE.caption, color: theme.ink, placeholderColor: theme.mute, backgroundColor: "#00000000", borderColor: "#00000000" }}
          />
        </View>
      </Label>
      <View style={{ flexDirection: "row", flexWrap: "wrap", rowGap: 2, minHeight: (CELL + 2) * 5 - 2 }}>
        {icons.length === 0 ? (
          <View style={{ padding: SPACE.sm }}>
            <Text style={{ fontSize: TYPE.row, color: theme.mute }}>No icon is called that.</Text>
          </View>
        ) : (
          icons.map((name) => {
            const on = name === icon;
            return (
              <View key={name} style={{ width: SLOT, alignItems: "center" }}>
                <View
                  accessibilityRole="radio"
                  accessibilityLabel={`Icon ${name}`}
                  accessibilityState={{ checked: on }}
                  onPress={() => onPick(name)}
                  style={{
                    width: CELL,
                    height: CELL,
                    flexShrink: 0,
                    borderRadius: CELL / 2,
                    alignItems: "center",
                    justifyContent: "center",
                    borderWidth: 2,
                    borderColor: on ? ink : "#00000000",
                    backgroundColor: on ? theme.panelHover : undefined,
                    hoverBackgroundColor: on ? undefined : theme.panelHover,
                  }}
                >
                  <Icon name={name} size={20} color={on ? previewInk : theme.mute} weight={on ? "fill" : "regular"} />
                </View>
              </View>
            );
          })
        )}
      </View>
    </View>
  );
}

function Label({ text, children }: { text: string; children?: React.ReactNode }): React.ReactElement {
  const theme = useTheme();
  return (
    <View style={{ flexDirection: "row", alignItems: "center", minHeight: 20, gap: SPACE.sm }}>
      <View style={{ flex: 1 }}>
        <Text style={{ fontSize: TYPE.caption, fontWeight: "semibold", color: theme.mute }}>{text}</Text>
      </View>
      {children}
    </View>
  );
}
