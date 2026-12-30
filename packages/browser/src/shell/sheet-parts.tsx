/** A request's sheet over the page (`Requests.tsx`): its frame, its words, its fields and its buttons. */
import { Text, TextInput, View } from "@mirinjs/metal";
import { HEIGHT, RADIUS, SHADOW, SPACE, TYPE, useTheme } from "../theme.ts";
import { useFieldKeys } from "./field-keys.ts";

const fill = { position: "absolute", top: 0, left: 0, right: 0, bottom: 0 } as const;

export function Button({
  label,
  primary = false,
  isDisabled = false,
  onPress,
}: {
  label: string;
  primary?: boolean;
  isDisabled?: boolean;
  onPress: () => void;
}): React.ReactElement {
  const theme = useTheme();
  return (
    <View
      accessibilityRole="button"
      accessibilityLabel={label}
      {...(isDisabled ? {} : { onPress })}
      style={{
        height: HEIGHT.small,
        opacity: isDisabled ? 0.45 : 1,
        paddingHorizontal: SPACE.md,
        borderRadius: RADIUS.control,
        alignItems: "center",
        justifyContent: "center",
        backgroundColor: primary ? theme.accent : theme.field,
        hoverBackgroundColor: primary || isDisabled ? undefined : theme.fieldHover,
      }}
    >
      <Text style={{ fontSize: TYPE.row, fontWeight: "semibold", color: primary ? "#FFFFFF" : theme.ink }}>{label}</Text>
    </View>
  );
}

/** A sheet over the page: the page dims behind it, and it waits for an answer. */
export function Sheet({ title, children }: { title: string; children: React.ReactNode }): React.ReactElement {
  const theme = useTheme();
  return (
    <View occlude style={{ ...fill, alignItems: "center", paddingTop: 72, backgroundColor: theme.scrim, borderRadius: RADIUS.card }}>
      <View
        accessibilityRole="dialog"
        accessibilityLabel={title}
        style={{
          width: 420,
          padding: SPACE.xl,
          gap: SPACE.md,
          backgroundColor: theme.panel,
          borderRadius: RADIUS.sheet,
          borderWidth: 1,
          borderColor: theme.popLine,
          shadow: SHADOW.sheet,
        }}
      >
        <Text style={{ fontSize: TYPE.body + 2, fontWeight: "semibold", color: theme.ink }}>{title}</Text>
        {children}
      </View>
    </View>
  );
}

export function Buttons({ children }: { children: React.ReactNode }): React.ReactElement {
  return (
    <View style={{ flexDirection: "row", justifyContent: "flex-end", gap: SPACE.sm, marginTop: SPACE.sm }}>
      {children}
    </View>
  );
}

export function Body({ children }: { children: string }): React.ReactElement | null {
  const theme = useTheme();
  if (!children) return null;
  return <Text style={{ fontSize: TYPE.body, color: theme.ink2 }}>{children}</Text>;
}

export function Field({
  value,
  onChange,
  onSubmit,
  placeholder,
  secure = false,
  autoFocus = false,
}: {
  value: string;
  onChange: (text: string) => void;
  onSubmit: () => void;
  placeholder?: string;
  secure?: boolean;
  autoFocus?: boolean;
}): React.ReactElement {
  const theme = useTheme();
  const fieldKeys = useFieldKeys();
  return (
    <TextInput
      value={value}
      autoFocus={autoFocus}
      secureTextEntry={secure}
      placeholder={placeholder}
      onChangeText={onChange}
      onSubmitEditing={onSubmit}
      onKeyPress={fieldKeys}
      style={{
        height: HEIGHT.row,
        fontSize: TYPE.body,
        color: theme.ink,
        placeholderColor: theme.mute,
        backgroundColor: theme.field,
        paddingLeft: SPACE.md,
        paddingRight: SPACE.md,
        borderRadius: RADIUS.control,
        borderColor: theme.line,
        focusBorderColor: theme.focus,
      }}
    />
  );
}
