/**
 * The pieces Toasti's own pages share (the canvas's `boards-pages.mjs`:
 * `head`, `searchField`, `card`, `sectionLabel`, `ghost`, `textBtn`): a
 * page's title with its controls, the pill search field, cards with
 * hairlines, the small section titles, bare icon buttons and pill text
 * buttons. On the page's own ground (`theme.page`).
 */
import { ScrollView, Text, TextInput, View } from "@mirinjs/metal";
import { inkOnFill } from "../colour.ts";
import { RADIUS, SPACE, TYPE, useTheme } from "../theme.ts";
import { useFieldKeys } from "./field-keys.ts";
import { Icon, type IconName } from "./icons.tsx";

/** The page's ground, scrolled, with the boards' padding (36 down, 48 in) and the content no wider than `max`. */
export function PageFrame({ children, max = 960 }: { children: React.ReactNode; max?: number }): React.ReactElement {
  const theme = useTheme();
  return (
    <View style={{ flex: 1, borderRadius: RADIUS.card, overflow: "hidden", backgroundColor: theme.page }}>
      <ScrollView style={{ flex: 1 }}>
        <View style={{ alignItems: "center" }}>
          <View style={{ width: "100%", maxWidth: max + 2 * SPACE.page, paddingTop: 36, paddingHorizontal: SPACE.page, paddingBottom: SPACE.page }}>
            {children}
          </View>
        </View>
      </ScrollView>
    </View>
  );
}

/** The page's title (32, the display face) and what sits at its right. */
export function PageHead({ title, children }: { title: string; children?: React.ReactNode }): React.ReactElement {
  const theme = useTheme();
  return (
    <View style={{ flexDirection: "row", alignItems: "center", gap: 10, minHeight: 44 }}>
      <View style={{ flex: 1 }}>
        <Text numberOfLines={1} style={{ fontSize: TYPE.page, fontFamily: "display", fontWeight: "semibold", color: theme.ink }}>
          {title}
        </Text>
      </View>
      {children}
    </View>
  );
}

/** The pill search field (36 high). */
export function PageSearch({
  value,
  hint,
  width,
  onChange,
}: {
  value: string;
  hint: string;
  width: number;
  onChange: (text: string) => void;
}): React.ReactElement {
  const theme = useTheme();
  const fieldKeys = useFieldKeys();
  return (
    <View
      style={{
        flexDirection: "row",
        alignItems: "center",
        gap: 9,
        width,
        flexShrink: 1,
        height: 36,
        paddingHorizontal: SPACE.md,
        borderRadius: 18,
        backgroundColor: theme.pageField,
      }}
    >
      <Icon name="search" size={16} color={theme.mute} />
      <View style={{ flex: 1 }}>
        <TextInput
          value={value}
          placeholder={hint}
          onChangeText={onChange}
          onKeyPress={fieldKeys}
          style={{
            height: 34,
            fontSize: TYPE.row,
            color: theme.ink,
            placeholderColor: theme.mute,
            backgroundColor: "#00000000",
            borderColor: "#00000000",
            focusBorderColor: "#00000000",
          }}
        />
      </View>
    </View>
  );
}

/** A small title over a card (12, semibold), with something at its right. */
export function SectionLabel({ text, children }: { text: string; children?: React.ReactNode }): React.ReactElement {
  const theme = useTheme();
  return (
    <View style={{ flexDirection: "row", alignItems: "center", gap: SPACE.sm, minHeight: 20, marginTop: 20, marginBottom: SPACE.sm, paddingHorizontal: SPACE.xs }}>
      <View style={{ flex: 1 }}>
        <Text style={{ fontSize: TYPE.caption, fontWeight: "semibold", color: theme.mute }}>{text}</Text>
      </View>
      {children}
    </View>
  );
}

/** A card of rows (radius 18, a hairline round it). */
export function PageCard({ children }: { children: React.ReactNode }): React.ReactElement {
  const theme = useTheme();
  return (
    <View style={{ borderRadius: RADIUS.card, borderWidth: 1, borderColor: theme.pageLine, backgroundColor: theme.card, overflow: "hidden" }}>
      {children}
    </View>
  );
}

/** A bare icon button (30, a circle on hover). */
export function GhostButton({ icon, label, onPress }: { icon: IconName; label: string; onPress: () => void }): React.ReactElement {
  const theme = useTheme();
  return (
    <View
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      style={{
        width: 30,
        height: 30,
        flexShrink: 0,
        borderRadius: 15,
        alignItems: "center",
        justifyContent: "center",
        hoverBackgroundColor: theme.pageHover,
      }}
    >
      <Icon name={icon} size={17} color={theme.mute} />
    </View>
  );
}

/** A pill text button: quiet (`plain`), the accent (`primary`) or red words (`danger`), with an icon before it. */
export function PageButton({
  label,
  icon,
  kind = "plain",
  height = 36,
  onPress,
}: {
  label: string;
  icon?: IconName;
  kind?: "plain" | "primary" | "danger";
  height?: number;
  onPress: () => void;
}): React.ReactElement {
  const theme = useTheme();
  const ink = kind === "primary" ? inkOnFill(theme.accentControl) : kind === "danger" ? theme.danger : theme.ink;
  return (
    <View
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      style={{
        flexDirection: "row",
        alignItems: "center",
        gap: 7,
        height,
        flexShrink: 0,
        paddingHorizontal: height > 32 ? 14 : SPACE.md,
        borderRadius: height / 2,
        backgroundColor: kind === "primary" ? theme.accentControl : theme.pageField,
        hoverBackgroundColor: kind === "primary" ? undefined : theme.pageHover,
      }}
    >
      {icon ? <Icon name={icon} size={16} color={kind === "plain" ? theme.mute : ink} /> : null}
      <Text style={{ fontSize: TYPE.row, fontWeight: "semibold", color: ink }}>{label}</Text>
    </View>
  );
}

/** A line saying the list is empty, or that nothing matched. */
export function EmptyNote({ title, note }: { title: string; note: string }): React.ReactElement {
  const theme = useTheme();
  return (
    <View style={{ alignItems: "center", paddingTop: SPACE.page, gap: SPACE.xs }}>
      <Text style={{ fontSize: TYPE.sheet, fontFamily: "display", fontWeight: "bold", color: theme.ink }}>{title}</Text>
      <Text style={{ fontSize: TYPE.row, color: theme.mute }}>{note}</Text>
    </View>
  );
}
