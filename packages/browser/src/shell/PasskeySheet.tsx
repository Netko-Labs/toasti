/**
 * Signing in, or making a passkey, with a phone or a security key (`state/passkeys.ts`): one sheet
 * whose steps are Chrome's. It stays up while the phone or the key is at work; Escape or Cancel
 * ends the request.
 */
import { ScrollView, Svg, Text, View } from "@mirinjs/metal";
import { useState } from "react";
import type { Answer } from "../bridge/protocol.ts";
import { codeMarkup, isPinReady, type PasskeyChoice, type PasskeyCode, type PasskeyRequest, type PasskeyWay } from "../state/passkeys.ts";
import { HEIGHT, RADIUS, SPACE, TYPE, useTheme } from "../theme.ts";
import { Icon, type IconName } from "./icons.tsx";
import { Body, Button, Buttons, Field, Sheet } from "./sheet-parts.tsx";

/** Taller lists of ways and accounts scroll. */
const LIST_HEIGHT = 260;
const CODE_SIZE = 184;
/** The light border a phone's camera finds a code by. */
const CODE_MARGIN = 16;

export function PasskeySheet({ request, answer }: { request: PasskeyRequest; answer: (a: Answer) => void }): React.ReactElement {
  const theme = useTheme();
  const { id, step, pin, accept } = request;
  const [typed, setTyped] = useState("");
  const [again, setAgain] = useState("");
  const isReady = accept?.isEnabled === true && !request.isBusy && (!pin || isPinReady(pin, typed, again));
  const goOn = () => {
    if (isReady) answer({ id, step, accept: true, ...(pin ? { pin: typed } : {}) });
  };
  return (
    <Sheet title={request.title}>
      <Body>{request.text}</Body>
      {request.account ? <Row icon="key" name={request.account.name} detail={request.account.detail} /> : null}
      {request.phone ? <Way icon="device-mobile" way={request.phone} /> : null}
      {request.code ? <Code code={request.code} /> : null}
      {request.key ? <Way icon="key" way={request.key} /> : null}
      {request.choices.length > 0 ? <Choices choices={request.choices} onPick={(pick) => answer({ id, step, pick })} /> : null}
      {pin ? <Field value={typed} onChange={setTyped} onSubmit={goOn} placeholder="PIN" secure autoFocus /> : null}
      {pin?.isNew ? <Field value={again} onChange={setAgain} onSubmit={goOn} placeholder="The PIN again" secure /> : null}
      {request.error ? <Text style={{ fontSize: TYPE.body, color: theme.danger }}>{request.error}</Text> : null}
      {[...request.notes, request.hint].filter(Boolean).map((note) => (
        <Text key={note} style={{ fontSize: TYPE.caption, color: theme.mute }}>
          {note}
        </Text>
      ))}
      {request.isBusy ? <Text style={{ fontSize: TYPE.caption, color: theme.mute }}>Waiting…</Text> : null}
      <Buttons>
        {request.other ? <Button label={request.other} onPress={() => answer({ id, step, other: true })} /> : null}
        {request.cancel ? <Button label={request.cancel} onPress={() => answer({ id })} /> : null}
        {accept ? <Button label={accept.label} primary isDisabled={!isReady} onPress={goOn} /> : null}
      </Buttons>
    </Sheet>
  );
}

function Choices({ choices, onPick }: { choices: readonly PasskeyChoice[]; onPick: (index: number) => void }): React.ReactElement {
  return (
    <ScrollView style={{ maxHeight: LIST_HEIGHT }}>
      <View style={{ gap: SPACE.xs }}>
        {choices.map((choice) => (
          <Row key={choice.index} icon="key" name={choice.name} detail={choice.detail} onPress={() => onPick(choice.index)} />
        ))}
      </View>
    </ScrollView>
  );
}

function Row({ icon, name, detail, onPress }: { icon: IconName; name: string; detail: string; onPress?: () => void }): React.ReactElement {
  const theme = useTheme();
  return (
    <View
      {...(onPress ? { accessibilityRole: "button" as const, accessibilityLabel: name, onPress } : {})}
      style={{
        flexDirection: "row",
        alignItems: "center",
        gap: SPACE.md,
        minHeight: HEIGHT.large,
        paddingHorizontal: SPACE.md,
        paddingVertical: SPACE.sm,
        borderRadius: RADIUS.card,
        backgroundColor: theme.field,
        ...(onPress ? { hoverBackgroundColor: theme.fieldHover } : {}),
      }}
    >
      <Icon name={icon} size={18} color={theme.mute} />
      <View style={{ flex: 1, minWidth: 0, gap: 1 }}>
        <Text numberOfLines={1} style={{ fontSize: TYPE.body, fontWeight: "semibold", color: theme.ink }}>
          {name}
        </Text>
        {detail ? (
          <Text style={{ fontSize: TYPE.caption, color: theme.mute }}>
            {detail}
          </Text>
        ) : null}
      </View>
      {onPress ? <Icon name="chevronRight" size={14} color={theme.mute} /> : null}
    </View>
  );
}

function Way({ icon, way }: { icon: IconName; way: PasskeyWay }): React.ReactElement {
  const theme = useTheme();
  return (
    <View style={{ flexDirection: "row", gap: SPACE.md }}>
      <Icon name={icon} size={18} color={theme.mute} />
      <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
        <Text style={{ fontSize: TYPE.body, fontWeight: "semibold", color: theme.ink }}>{way.title}</Text>
        <Body>{way.text}</Body>
      </View>
    </View>
  );
}

/** Black on white in the dark theme too: a camera reads it that way round. */
function Code({ code }: { code: PasskeyCode }): React.ReactElement {
  return (
    <View style={{ alignItems: "center" }}>
      <View
        accessibilityRole="image"
        accessibilityLabel="A code to scan with your phone's camera"
        style={{ padding: CODE_MARGIN, borderRadius: RADIUS.menu, backgroundColor: "#FFFFFF" }}
      >
        <Svg markup={codeMarkup(code)} size={CODE_SIZE} color="#000000" />
      </View>
    </View>
  );
}
