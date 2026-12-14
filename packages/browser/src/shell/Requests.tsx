/**
 * What Chrome asks the shell to show over a page, drawn in Metal
 * (docs/bridge.md, "Popups and dialogs"): a context menu at the pointer, a
 * `<select>`'s options under it, JavaScript dialogs, logins and permission
 * prompts as sheets over the page, and a notification request held quietly
 * as a chip, and the pickers of date, time and colour fields
 * (`Pickers.tsx`). Each is answered by its id (`answer`); a press outside a
 * menu or Escape dismisses it.
 *
 * Laid over the page area: Chrome's places are the page's coordinates.
 */
import { Text, TextInput, View } from "@mirinjs/metal";
import { useState } from "react";
import type { Answer, MenuItem, PermissionKind, SelectItem, ShellRequest } from "../bridge/protocol.ts";
import { HEIGHT, RADIUS, SHADOW, SPACE, TYPE, useTheme } from "../theme.ts";
import { Icon } from "./icons.tsx";
import { useFieldKeys } from "./field-keys.ts";
import { Picker } from "./Pickers.tsx";

const MENU_WIDTH = 232;
const ROW = HEIGHT.menu;
/** A menu's inside edge (the Menus board). */
const PAD = 6;

const fill = { position: "absolute", top: 0, left: 0, right: 0, bottom: 0 } as const;

/** The request shown: a menu or popup first, then the oldest sheet; quiet ones are chips. */
export function frontRequest(requests: readonly ShellRequest[]): ShellRequest | null {
  const popup = requests.find((r) => r.type === "menu" || r.type === "select" || r.type === "picker");
  return popup ?? requests.find((r) => !(r.type === "permission" && r.quiet)) ?? null;
}

export function Requests({
  requests,
  answer,
}: {
  /** The shown tab's requests, oldest first. */
  requests: readonly ShellRequest[];
  answer: (answer: Answer) => void;
}): React.ReactElement | null {
  const front = frontRequest(requests);
  const quiet = requests.filter((r) => r.type === "permission" && r.quiet);
  if (!front && quiet.length === 0) return null;
  return (
    <View style={fill}>
      {quiet.map((r) => (r.type === "permission" ? <QuietChip key={r.id} request={r} answer={answer} /> : null))}
      {front ? (
        // A trap, new for each request: as it appears it takes the keyboard from the page, so
        // Escape reaches the shell and not the page behind it (mirin's `focusTrap`).
        <View key={`${front.type}:${front.id}`} focusTrap style={fill}>
          {front.type === "menu" ? <Menu request={front} answer={answer} /> : null}
          {front.type === "select" ? <Select request={front} answer={answer} /> : null}
          {front.type === "picker" ? <Picker request={front} answer={answer} /> : null}
          {front.type === "dialog" ? <DialogSheet request={front} answer={answer} /> : null}
          {front.type === "auth" ? <AuthSheet request={front} answer={answer} /> : null}
          {front.type === "permission" ? <PermissionSheet request={front} answer={answer} /> : null}
        </View>
      ) : null}
    </View>
  );
}

/** Presses outside a popup put it away. */
function Outside({ onPress }: { onPress: () => void }): React.ReactElement {
  return <View accessibilityLabel="Close" occlude onPress={onPress} style={fill} />;
}

function Popup({ left, top, width, children }: { left: number; top: number; width: number; children: React.ReactNode }) {
  const theme = useTheme();
  return (
    <View
      accessibilityRole="menu"
      occlude
      style={{
        position: "absolute",
        left,
        top,
        width,
        padding: PAD,
        backgroundColor: theme.panel,
        borderRadius: RADIUS.menu,
        borderWidth: 1,
        borderColor: theme.popLine,
        shadow: SHADOW.pop,
      }}
    >
      {children}
    </View>
  );
}

function Row({
  label,
  enabled = true,
  checked,
  muted = false,
  onPress,
}: {
  label: string;
  enabled?: boolean;
  /** A `<select>`'s chosen option shows a check; undefined leaves no room for one. */
  checked?: boolean;
  muted?: boolean;
  onPress?: () => void;
}): React.ReactElement {
  const theme = useTheme();
  return (
    <View
      accessibilityRole="menuitem"
      accessibilityLabel={label}
      onPress={enabled ? onPress : undefined}
      style={{
        height: ROW,
        flexDirection: "row",
        alignItems: "center",
        gap: 10,
        paddingHorizontal: 10,
        borderRadius: RADIUS.item,
        hoverBackgroundColor: enabled && onPress ? theme.panelHover : undefined,
      }}
    >
      {checked === undefined ? null : (
        <View style={{ width: 14 }}>{checked ? <Icon name="check" size={14} color={theme.accentInk} weight="bold" /> : null}</View>
      )}
      <Text
        style={{
          fontSize: TYPE.row,
          color: !enabled ? theme.off : muted ? theme.mute : theme.ink,
          fontWeight: muted ? "semibold" : "normal",
        }}
      >
        {label}
      </Text>
    </View>
  );
}

function Line(): React.ReactElement {
  const theme = useTheme();
  return <View style={{ height: 1, marginTop: 5, marginBottom: 5, marginLeft: 8, marginRight: 8, backgroundColor: theme.line }} />;
}

function Menu({ request, answer }: { request: Extract<ShellRequest, { type: "menu" }>; answer: (a: Answer) => void }) {
  return (
    <>
      <Outside onPress={() => answer({ id: request.id })} />
      <Popup left={request.x} top={request.y} width={MENU_WIDTH}>
        {request.items.map((item: MenuItem, i) =>
          "separator" in item ? (
            // biome-ignore lint/suspicious/noArrayIndexKey: a line has no id
            <Line key={`line-${i}`} />
          ) : (
            <Row
              key={item.id}
              label={item.label}
              enabled={item.enabled}
              onPress={() => answer({ id: request.id, choice: item.id })}
            />
          ),
        )}
      </Popup>
    </>
  );
}

function Select({ request, answer }: { request: Extract<ShellRequest, { type: "select" }>; answer: (a: Answer) => void }) {
  return (
    <>
      <Outside onPress={() => answer({ id: request.id })} />
      <Popup left={request.x} top={request.y + request.height + 2} width={Math.max(request.width, 160)}>
        {request.items.map((item: SelectItem, index) => {
          // biome-ignore lint/suspicious/noArrayIndexKey: options are by index
          if (item.kind === "separator") return <Line key={index} />;
          if (item.kind === "group") return <Row key={index} label={item.label} muted />;
          return (
            <Row
              // biome-ignore lint/suspicious/noArrayIndexKey: options are by index
              key={index}
              label={item.label}
              enabled={item.enabled}
              checked={index === request.selected || item.checked}
              onPress={() => answer({ id: request.id, indices: [index] })}
            />
          );
        })}
      </Popup>
    </>
  );
}

function Button({
  label,
  primary = false,
  onPress,
}: {
  label: string;
  primary?: boolean;
  onPress: () => void;
}): React.ReactElement {
  const theme = useTheme();
  return (
    <View
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      style={{
        height: HEIGHT.small,
        paddingHorizontal: SPACE.md,
        borderRadius: RADIUS.control,
        alignItems: "center",
        justifyContent: "center",
        backgroundColor: primary ? theme.accent : theme.field,
        hoverBackgroundColor: primary ? undefined : theme.fieldHover,
      }}
    >
      <Text style={{ fontSize: TYPE.row, fontWeight: "semibold", color: primary ? "#FFFFFF" : theme.ink }}>{label}</Text>
    </View>
  );
}

/** A sheet over the page: the page dims behind it, and it waits for an answer. */
function Sheet({ title, children }: { title: string; children: React.ReactNode }): React.ReactElement {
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

function Buttons({ children }: { children: React.ReactNode }): React.ReactElement {
  return (
    <View style={{ flexDirection: "row", justifyContent: "flex-end", gap: SPACE.sm, marginTop: SPACE.sm }}>
      {children}
    </View>
  );
}

function Body({ children }: { children: string }): React.ReactElement | null {
  const theme = useTheme();
  if (!children) return null;
  return <Text style={{ fontSize: TYPE.body, color: theme.ink2 }}>{children}</Text>;
}

function Field({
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

/** Where the page that asks is, for a sheet's words: its host, or the address. */
export function siteOf(url: string): string {
  try {
    return new URL(url).host || url;
  } catch {
    return url;
  }
}

function DialogSheet({
  request,
  answer,
}: {
  request: Extract<ShellRequest, { type: "dialog" }>;
  answer: (a: Answer) => void;
}): React.ReactElement {
  const [text, setText] = useState(request.default);
  const ok = () => answer({ id: request.id, accept: true, text });
  const cancel = () => answer({ id: request.id, accept: false });
  if (request.kind === "beforeunload") {
    return (
      <Sheet title={request.reload ? "Reload this site?" : "Leave this site?"}>
        <Body>Changes you made may not be saved.</Body>
        <Buttons>
          <Button label="Stay" onPress={cancel} />
          <Button label={request.reload ? "Reload" : "Leave"} primary onPress={ok} />
        </Buttons>
      </Sheet>
    );
  }
  return (
    <Sheet title={request.title || "This page says"}>
      <Body>{request.message}</Body>
      {request.kind === "prompt" ? <Field value={text} onChange={setText} onSubmit={ok} autoFocus /> : null}
      <Buttons>
        {request.kind === "alert" ? null : <Button label="Cancel" onPress={cancel} />}
        <Button label="OK" primary onPress={ok} />
      </Buttons>
    </Sheet>
  );
}

function AuthSheet({
  request,
  answer,
}: {
  request: Extract<ShellRequest, { type: "auth" }>;
  answer: (a: Answer) => void;
}): React.ReactElement {
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const signIn = () => answer({ id: request.id, username, password });
  return (
    <Sheet title={request.proxy ? "The proxy asks you to sign in" : `Sign in to ${request.authority}`}>
      <Body>{request.explanation}</Body>
      <Field value={username} onChange={setUsername} onSubmit={signIn} placeholder="Username" autoFocus />
      <Field value={password} onChange={setPassword} onSubmit={signIn} placeholder="Password" secure />
      <Buttons>
        <Button label="Cancel" onPress={() => answer({ id: request.id })} />
        <Button label="Sign in" primary onPress={signIn} />
      </Buttons>
    </Sheet>
  );
}

const WANTS: Record<PermissionKind, string> = {
  camera: "use your camera",
  microphone: "use your microphone",
  location: "know your location",
  notifications: "send you notifications",
  clipboard: "see what you copy",
};

/** "use your camera and microphone", in the order Chrome asked. */
export function wants(kinds: readonly PermissionKind[]): string {
  const parts = kinds.map((kind) => WANTS[kind]);
  if (parts.length <= 1) return parts[0] ?? "";
  // "use your camera and use your microphone" reads better as one verb.
  if (kinds.every((k) => k === "camera" || k === "microphone")) return "use your camera and microphone";
  return `${parts.slice(0, -1).join(", ")} and ${parts.at(-1)}`;
}

function PermissionSheet({
  request,
  answer,
}: {
  request: Extract<ShellRequest, { type: "permission" }>;
  answer: (a: Answer) => void;
}): React.ReactElement {
  return (
    <Sheet title={`${siteOf(request.origin)} wants to ${wants(request.kinds)}`}>
      <Buttons>
        <Button label="Block" onPress={() => answer({ id: request.id, decision: "block" })} />
        <Button label="Allow this time" onPress={() => answer({ id: request.id, decision: "allowOnce" })} />
        <Button label="Allow" primary onPress={() => answer({ id: request.id, decision: "allow" })} />
      </Buttons>
    </Sheet>
  );
}

/** A notification request held quietly: it tells the site nothing until the person answers. */
function QuietChip({
  request,
  answer,
}: {
  request: Extract<ShellRequest, { type: "permission" }>;
  answer: (a: Answer) => void;
}): React.ReactElement {
  const theme = useTheme();
  return (
    <View
      occlude
      style={{
        position: "absolute",
        right: SPACE.md,
        bottom: SPACE.md,
        flexDirection: "row",
        alignItems: "center",
        gap: SPACE.sm,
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
      <Text style={{ fontSize: TYPE.row, color: theme.ink }}>
        {`${siteOf(request.origin)} wants to ${wants(request.kinds)}`}
      </Text>
      <Button label="Block" onPress={() => answer({ id: request.id, decision: "block" })} />
      <Button label="Allow" primary onPress={() => answer({ id: request.id, decision: "allow" })} />
    </View>
  );
}
