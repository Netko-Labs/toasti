/**
 * What Chrome asks the shell to show over a page, drawn in Metal
 * (docs/bridge.md, "Popups and dialogs"): a context menu at the pointer (`PageMenu.tsx`), a
 * `<select>`'s options under it (`SelectList.tsx`), JavaScript dialogs, logins and permission
 * prompts an extension's install (what it may do) and passkeys as sheets over the page, and a
 * notification request held quietly
 * as a chip, and the pickers of date, time and colour fields
 * (`Pickers.tsx`). Each is answered by its id (`answer`); a press outside a
 * menu or Escape dismisses it.
 *
 * Laid over the whole window: a popup is placed from the painted box of the embed it came from
 * (Chrome's places are that page's coordinates, `state/popups.ts`), and its outside covers the
 * window, the sidebar included; the sheets are laid over the page area.
 */
import { Text, View } from "@mirinjs/metal";
import { useState } from "react";
import type { Answer, FileRequest, PermissionKind, ShellRequest } from "../bridge/protocol.ts";
import { chooserStart } from "../state/folders.ts";
import type { Size } from "../state/place.ts";
import { type Box, inWindow, type Owners } from "../state/popups.ts";
import { HEIGHT, RADIUS, SHADOW, SPACE, TYPE, useTheme } from "../theme.ts";
import { ExtensionInstallSheet } from "./ExtensionSheet.tsx";
import { FolderPicker } from "./FolderPicker.tsx";
import { useNativeMenus } from "./native-menu.tsx";
import { type MenuContext, PageMenu } from "./PageMenu.tsx";
import { PasskeySheet } from "./PasskeySheet.tsx";
import { Picker } from "./Pickers.tsx";
import { SelectList } from "./SelectList.tsx";
import { Body, Button, Buttons, Field, Sheet } from "./sheet-parts.tsx";

const fill = { position: "absolute", top: 0, left: 0, right: 0, bottom: 0 } as const;

/** The request shown: a menu or popup first, then the oldest sheet; quiet ones are chips. */
export function frontRequest(requests: readonly ShellRequest[]): ShellRequest | null {
  const popup = requests.find((r) => r.type === "menu" || r.type === "select" || r.type === "picker");
  return popup ?? requests.find((r) => !(r.type === "permission" && r.quiet)) ?? null;
}

export function Requests({
  requests,
  answer,
  menu,
  home = "/",
  owners,
  area = null,
  idOf,
  window,
}: {
  /** The window's size: a popup is kept inside it (`state/place.ts`); measured here until the shell knows it. */
  window?: Size;
  /** The requests of the pages that show, oldest first (`shownRequests`). */
  requests: readonly ShellRequest[];
  answer: (answer: Answer) => void;
  menu?: MenuContext;
  /** The person's home folder, where a file dialog with no place opens. */
  home?: string;
  /** Where each showing page's embed is painted, by tab (`Page`'s `onOwners`): a popup goes there. */
  owners: Owners;
  /** The page area, in window pixels: the sheets go over it (the whole window until it is known). */
  area?: Box | null;
  /** The shell's tab for Chrome's. */
  idOf: (engineTab: number) => string;
}): React.ReactElement | null {
  const front = frontRequest(requests);
  const isNative = useNativeMenus() !== null && front?.type === "menu";
  const quiet = requests.filter((r) => r.type === "permission" && r.quiet);
  // The layer covers the window: until the shell says its size, the layer's own is it. A popup waits for one.
  const [measured, setMeasured] = useState<Size | null>(null);
  const bounds = window ?? measured;
  if (!front && quiet.length === 0) return null;
  const owner =
    bounds && front && (front.type === "menu" || front.type === "select" || front.type === "picker") ? owners.get(idOf(front.tab)) : undefined;
  const sheets = area ? { position: "absolute", left: area.x, top: area.y, width: area.width, height: area.height } as const : fill;
  return (
    <View
      style={fill}
      onLayout={(box) => setMeasured((was) => (was && was.width === box.width && was.height === box.height ? was : { width: box.width, height: box.height }))}
    >
      <View style={sheets}>
        {quiet.map((r) => (r.type === "permission" ? <QuietChip key={r.id} request={r} answer={answer} /> : null))}
      </View>
      {front ? (
        // A trap, new for each request: as it appears it takes the keyboard from the page, so
        // Escape reaches the shell and not the page behind it (mirin's `focusTrap`). A menu of
        // macOS's takes the keys itself, and the page keeps its focus.
        <View key={`${front.type}:${front.id}:${front.type === "passkey" ? front.step : ""}`} focusTrap={!isNative} style={owner ? fill : sheets}>
          {front.type === "menu" && owner && bounds ? <PageMenu request={inWindow(front, owner)} answer={answer} context={menu} bounds={bounds} /> : null}
          {front.type === "select" && owner && bounds ? <SelectList request={inWindow(front, owner)} answer={answer} bounds={bounds} /> : null}
          {front.type === "picker" && owner ? <Picker request={inWindow(front, owner)} answer={answer} /> : null}
          {front.type === "dialog" ? <DialogSheet request={front} answer={answer} /> : null}
          {front.type === "auth" ? <AuthSheet request={front} answer={answer} /> : null}
          {front.type === "permission" ? <PermissionSheet request={front} answer={answer} /> : null}
          {front.type === "extensionInstall" ? <ExtensionInstallSheet request={front} answer={answer} /> : null}
          {front.type === "passkey" ? <PasskeySheet request={front} answer={answer} /> : null}
          {front.type === "file" ? <FileSheet request={front} answer={answer} home={home} /> : null}
        </View>
      ) : null}
    </View>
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

const FILE_TITLES: Record<FileRequest["kind"], string> = {
  open: "Open a file",
  openMulti: "Open files",
  folder: "Choose a folder",
  save: "Save as",
};

/** Chrome's file dialog, in the shell's chooser (`FolderPicker`); Cancel answers with no paths. */
function FileSheet({ request, answer, home }: { request: FileRequest; answer: (a: Answer) => void; home: string }) {
  const start = chooserStart(request.path, home);
  const extensions = request.accept.flatMap((type) => type.extensions);
  const cancel = () => answer({ id: request.id });
  const title = request.title || FILE_TITLES[request.kind];
  if (request.kind === "folder") {
    return <FolderPicker title={title} start={start.folder} home={home} onPick={(folder) => answer({ id: request.id, paths: [folder] })} onCancel={cancel} />;
  }
  return (
    <FolderPicker
      title={title}
      start={start.folder}
      home={home}
      onCancel={cancel}
      files={{
        mode: request.kind,
        extensions: extensions.length > 0 ? extensions : null,
        allFiles: request.allFiles,
        name: start.name,
        onPick: (paths) => answer({ id: request.id, paths }),
      }}
    />
  );
}
