/**
 * Adding an extension (or turning one back on, giving it more, or removing one another asked to):
 * a consent moment, so it says what the extension may do and leaves the choice to the person;
 * Escape or Cancel says no.
 */
import { ScrollView, Text, View } from "@mirinjs/metal";
import type { Answer } from "../bridge/protocol.ts";
import { faviconFile } from "../favicon-files.ts";
import { type ExtensionInstallRequest, type ExtensionPermission, installWords } from "../state/extensions.ts";
import { RADIUS, SPACE, TYPE, useTheme } from "../theme.ts";
import { ExtensionIcon } from "./ExtensionsPage.tsx";
import { Body, Button, Buttons, Sheet } from "./sheet-parts.tsx";

/** Taller lists of permissions scroll. */
const LIST_HEIGHT = 260;

export function ExtensionInstallSheet({
  request,
  answer,
}: {
  request: ExtensionInstallRequest;
  answer: (a: Answer) => void;
}): React.ReactElement {
  const theme = useTheme();
  const words = installWords(request);
  const icon = request.icon ? (faviconFile(request.icon) ?? "") : "";
  const source = request.webStore ? "From the Chrome Web Store" : "Not from the Chrome Web Store";
  return (
    <Sheet title={words.title}>
      <View style={{ flexDirection: "row", alignItems: "center", gap: SPACE.md, padding: SPACE.md, borderRadius: RADIUS.card, backgroundColor: theme.field }}>
        <ExtensionIcon icon={icon} size={36} />
        <View style={{ flex: 1, minWidth: 0, gap: 1 }}>
          <Text numberOfLines={1} style={{ fontSize: TYPE.body, fontWeight: "semibold", color: theme.ink }}>
            {request.name || "Extensions"}
          </Text>
          <Text numberOfLines={1} style={{ fontSize: TYPE.caption, color: theme.mute }}>
            {request.version ? `${source} · ${request.version}` : source}
          </Text>
        </View>
      </View>
      {request.kind === "remove" ? (
        <Body>{request.by ? `“${request.by}” asks to remove it, with what it kept.` : "It goes from Toasti, with what it kept."}</Body>
      ) : (
        <Permissions permissions={request.permissions} />
      )}
      <Buttons>
        <Button label="Cancel" onPress={() => answer({ id: request.id, accept: false })} />
        <Button label={words.accept} primary onPress={() => answer({ id: request.id, accept: true })} />
      </Buttons>
    </Sheet>
  );
}

function Permissions({ permissions }: { permissions: readonly ExtensionPermission[] }): React.ReactElement {
  const theme = useTheme();
  if (permissions.length === 0) return <Body>It asks for no special access.</Body>;
  return (
    <View style={{ gap: SPACE.sm }}>
      <Body>It will be able to:</Body>
      <ScrollView style={{ maxHeight: LIST_HEIGHT }}>
        <View style={{ gap: SPACE.sm }}>
          {permissions.map((permission, index) => (
            // biome-ignore lint/suspicious/noArrayIndexKey: one request's fixed list
            <View key={index} style={{ flexDirection: "row", gap: SPACE.sm }}>
              <View style={{ width: 5, height: 5, marginTop: 7, flexShrink: 0, borderRadius: 3, backgroundColor: theme.mute }} />
              <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
                <Body>{permission.text}</Body>
                {permission.details.map((line) => (
                  <Text key={line} style={{ fontSize: TYPE.caption, color: theme.mute }}>
                    {line}
                  </Text>
                ))}
              </View>
            </View>
          ))}
        </View>
      </ScrollView>
    </View>
  );
}
