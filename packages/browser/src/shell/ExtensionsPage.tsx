/**
 * Extensions (`toasti:extensions`; the canvas's Extensions board): Chrome's extensions
 * (`state/extensions.ts`) as cards, two to a row: the extension's icon, name and what it does,
 * its switch; under them where it may run (a pill that opens the site-access menu), a pin that
 * puts its button in the site controls, and ⋯ (details, reload, remove:
 * `ExtensionMenus.tsx`). A search over names and descriptions, and developer mode with
 * "Load unpacked…" (Toasti's own folder picker). Chrome owns them: every change is asked of
 * it, and the page shows what it sends back.
 *
 * No "Get extensions": installing from the Web Store has no prompt yet (docs/bridge.md,
 * "Installing"), so a button there would lead nowhere.
 */
import { Image, Text, View } from "@mirinjs/metal";
import { useRef, useState } from "react";
import type { ExtensionInfo, ExtensionsState } from "../state/extensions.ts";
import { accessChangeable, accessLabel, pinToggled, shownExtensions } from "../state/extensions-page.ts";
import { homeShort } from "../state/folders.ts";
import type { Action, BrowserState } from "../state/types.ts";
import { RADIUS, SPACE, TYPE, useTheme } from "../theme.ts";
import type { Box } from "./drag.ts";
import { FolderPicker } from "./FolderPicker.tsx";
import { Icon } from "./icons.tsx";
import { EmptyNote, PageButton, PageCard, PageFrame, PageHead, PageSearch } from "./page-parts.tsx";

type Dispatch = (action: Action) => void;

/** Where "Get extensions" goes: Chrome asks before one is added from there (`docs/bridge.md`, "Installing"). */
export const WEB_STORE = "https://chromewebstore.google.com/";

export function ExtensionsPage({
  state,
  dispatch,
  home,
  canInstall = false,
}: {
  state: BrowserState;
  dispatch: Dispatch;
  home?: string;
  /** Chrome asks in the shell before an extension is added (its hello lists `extensionInstall`). */
  canInstall?: boolean;
}): React.ReactElement {
  const theme = useTheme();
  const [query, setQuery] = useState("");
  // Which chooser is up: a folder for Load unpacked, or a `.crx` to install.
  const [picking, setPicking] = useState<"folder" | "crx" | null>(null);
  // Inside a scroll view a flexible width follows the content: the cards take a measured half.
  const [width, setWidth] = useState(0);
  const cardWidth = width > 0 ? Math.floor((width - SPACE.md) / 2) : undefined;
  const now = state.extensions;
  const shown = now ? shownExtensions(now.extensions, query) : [];
  const pinned = state.prefs.pinnedExtensions;
  const rows: ExtensionInfo[][] = [];
  for (let at = 0; at < shown.length; at += 2) rows.push(shown.slice(at, at + 2));
  return (
    <View style={{ flex: 1 }}>
      <PageFrame>
        <PageHead title="Extensions">
          <PageSearch value={query} hint="Search extensions" width={240} onChange={setQuery} />
          {canInstall ? <PageButton label="Get extensions" icon="storefront" onPress={() => dispatch({ type: "go", text: WEB_STORE, newTab: true })} /> : null}
        </PageHead>
        {!now ? (
          <EmptyNote title="No extensions here yet" note="They show once Chrome has sent them." />
        ) : shown.length === 0 ? (
          query.trim() !== "" ? (
            <EmptyNote title={`No extension matches “${query.trim()}”`} note="Try a word from its name or what it does." />
          ) : (
            <EmptyNote title="No extensions yet" note={canInstall ? "Get one from the Chrome Web Store, or turn on developer mode to load one from a folder." : "Turn on developer mode to load one from a folder."} />
          )
        ) : (
          <View style={{ gap: SPACE.md, marginTop: SPACE.xl }} onLayout={(box) => setWidth((was) => (Math.abs(was - box.width) < 1 ? was : box.width))}>
            {rows.map((row) => (
              <View key={row[0]?.id} style={{ flexDirection: "row", gap: SPACE.md }}>
                {row.map((extension) => (
                  <ExtensionCard
                    key={extension.id}
                    extension={extension}
                    width={cardWidth}
                    pinned={pinned.includes(extension.id)}
                    dispatch={dispatch}
                    onPin={() => dispatch({ type: "setPrefs", prefs: { pinnedExtensions: pinToggled(pinned, extension.id) } })}
                  />
                ))}
              </View>
            ))}
          </View>
        )}
        {now ? <DeveloperMode state={now} home={home} dispatch={dispatch} onLoad={() => setPicking("folder")} onInstall={canInstall ? () => setPicking("crx") : undefined} /> : null}
        <View style={{ height: 1, marginTop: SPACE.sm, backgroundColor: theme.page }} />
      </PageFrame>
      {picking === "folder" ? (
        <FolderPicker
          title="Load an unpacked extension"
          start={home ?? "/"}
          home={home ?? "/"}
          onCancel={() => setPicking(null)}
          onPick={(path) => {
            setPicking(null);
            dispatch({ type: "loadUnpacked", path });
          }}
        />
      ) : null}
      {picking === "crx" ? (
        <FolderPicker
          title="Install an extension from a file"
          start={home ?? "/"}
          home={home ?? "/"}
          onCancel={() => setPicking(null)}
          files={{
            mode: "open",
            extensions: ["crx"],
            allFiles: false,
            // Chrome asks the person in the request dialog before it installs (`dashi_extension_install.cc`).
            onPick: ([path]) => {
              setPicking(null);
              if (path) dispatch({ type: "installExtensionFile", path });
            },
          }}
        />
      ) : null}
    </View>
  );
}

function ExtensionCard({
  extension,
  width,
  pinned,
  dispatch,
  onPin,
}: {
  extension: ExtensionInfo;
  /** Half the page, once measured. */
  width?: number;
  pinned: boolean;
  dispatch: Dispatch;
  onPin: () => void;
}): React.ReactElement {
  const theme = useTheme();
  const access = useRef<Box | null>(null);
  const more = useRef<Box | null>(null);
  const changeable = accessChangeable(extension);
  const name = extension.name || extension.id;
  const below = (box: Box | null): { x: number; y: number } => ({ x: box?.x ?? 0, y: box ? box.y + box.height + 4 : 0 });
  return (
    <View
      style={{
        ...(width !== undefined ? { width, flexShrink: 0 } : { flex: 1, minWidth: 0 }),
        gap: SPACE.md,
        padding: SPACE.lg,
        borderRadius: RADIUS.card,
        borderWidth: 1,
        borderColor: theme.pageLine,
        backgroundColor: theme.card,
      }}
    >
      <View style={{ flexDirection: "row", alignItems: "flex-start", gap: SPACE.md }}>
        <ExtensionIcon icon={extension.icon} size={40} on={extension.enabled} />
        <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
          <View style={{ flexDirection: "row", alignItems: "center", gap: SPACE.sm }}>
            <View style={{ flexShrink: 1 }}>
              <Text numberOfLines={1} style={{ fontSize: TYPE.body, fontWeight: "semibold", color: theme.ink }}>
                {name}
              </Text>
            </View>
            {extension.unpacked ? <Tag text="Unpacked" /> : null}
          </View>
          <Text style={{ fontSize: TYPE.row, color: theme.mute, lineHeight: 18 }}>
            {extension.description}
          </Text>
          {extension.newPermissions ? (
            <View style={{ flexDirection: "row", alignItems: "flex-start", gap: SPACE.xs, marginTop: 2 }}>
              <View style={{ paddingTop: 2, flexShrink: 0 }}>
                <Icon name="alert" size={13} color={theme.ink} />
              </View>
              <View style={{ flex: 1, minWidth: 0 }}>
                <Text style={{ fontSize: TYPE.caption, color: theme.ink }}>Its update asks for more: turn it on to see what.</Text>
              </View>
            </View>
          ) : null}
        </View>
        <Switch
          on={extension.enabled}
          label={`${name}: ${extension.enabled ? "on" : "off"}`}
          enabled={extension.canDisable}
          onToggle={() => dispatch({ type: "enableExtension", id: extension.id, enabled: !extension.enabled })}
        />
      </View>
      <View style={{ flexDirection: "row", alignItems: "center", gap: SPACE.sm }}>
        <View
          accessibilityRole={changeable ? "button" : undefined}
          accessibilityLabel={`${name}: site access, ${accessLabel(extension)}`}
          onLayout={(box) => {
            access.current = box;
          }}
          onPress={changeable ? () => dispatch({ type: "openExtensionMenu", id: extension.id, ...below(access.current), step: "access" }) : undefined}
          style={{
            flexDirection: "row",
            alignItems: "center",
            gap: 5,
            height: 28,
            flexShrink: 1,
            paddingLeft: 10,
            paddingRight: changeable ? 9 : SPACE.md,
            borderRadius: 14,
            backgroundColor: theme.pageField,
            hoverBackgroundColor: changeable ? theme.pageHover : undefined,
          }}
        >
          <Icon name="globe" size={14} color={theme.mute} />
          <Text numberOfLines={1} style={{ fontSize: TYPE.caption, fontWeight: "semibold", color: extension.enabled ? theme.ink : theme.mute }}>
            {accessLabel(extension)}
          </Text>
          {changeable ? <Icon name="chevronDown" size={12} color={theme.mute} weight="bold" /> : null}
        </View>
        <View style={{ flex: 1 }} />
        {extension.action ? (
          <SmallButton
            icon="pin"
            label={pinned ? `Unpin ${name} from the site controls` : `Pin ${name} to the site controls`}
            on={pinned}
            onPress={onPin}
          />
        ) : null}
        <View
          onLayout={(box) => {
            more.current = box;
          }}
        >
          <SmallButton
            icon="more"
            label={`${name}: more`}
            onPress={() => dispatch({ type: "openExtensionMenu", id: extension.id, ...below(more.current), step: "more" })}
          />
        </View>
      </View>
    </View>
  );
}

/** The extension's own icon (Chrome's file), or a bare puzzle piece when it has none. Faded while it is off. */
export function ExtensionIcon({ icon, size, on = true }: { icon: string; size: number; on?: boolean }): React.ReactElement {
  const theme = useTheme();
  const [failed, setFailed] = useState(false);
  return (
    <View style={{ width: size, height: size, flexShrink: 0, alignItems: "center", justifyContent: "center", opacity: on ? 1 : 0.5 }}>
      {icon && !failed ? (
        <Image source={icon} resizeMode="contain" onError={() => setFailed(true)} style={{ width: size, height: size }} />
      ) : (
        <Icon name="puzzle-piece" size={Math.round(size * 0.78)} color={theme.mute} weight="fill" />
      )}
    </View>
  );
}

function Tag({ text }: { text: string }): React.ReactElement {
  const theme = useTheme();
  return (
    <View style={{ height: 20, paddingHorizontal: SPACE.sm, borderRadius: 10, justifyContent: "center", flexShrink: 0, backgroundColor: theme.pageField }}>
      <Text style={{ fontSize: 11, fontWeight: "semibold", color: theme.mute }}>{text}</Text>
    </View>
  );
}

function SmallButton({ icon, label, on = false, onPress }: { icon: "pin" | "more"; label: string; on?: boolean; onPress: () => void }): React.ReactElement {
  const theme = useTheme();
  return (
    <View
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={icon === "pin" ? { selected: on } : undefined}
      onPress={onPress}
      style={{ width: 28, height: 28, flexShrink: 0, borderRadius: 14, alignItems: "center", justifyContent: "center", hoverBackgroundColor: theme.pageHover }}
    >
      <Icon name={icon} size={icon === "pin" ? 16 : 15} color={on ? theme.accentInk : theme.mute} weight={on ? "fill" : "regular"} />
    </View>
  );
}

/** The page's switch (Settings' look): the accent when on; faded when policy keeps it as it is. */
export function Switch({ on, label, enabled = true, onToggle }: { on: boolean; label: string; enabled?: boolean; onToggle: () => void }): React.ReactElement {
  const theme = useTheme();
  return (
    <View
      accessibilityRole="switch"
      accessibilityLabel={label}
      accessibilityState={{ checked: on, disabled: !enabled }}
      onPress={enabled ? onToggle : undefined}
      style={{ width: 40, height: 24, flexShrink: 0, borderRadius: RADIUS.pill, opacity: enabled ? 1 : 0.5, backgroundColor: on ? theme.accent : theme.off }}
    >
      <View
        style={{
          position: "absolute",
          top: 3,
          left: on ? 19 : 3,
          width: 18,
          height: 18,
          borderRadius: 9,
          backgroundColor: "#FFFFFF",
          shadow: "0 1 2 0 #00000040",
        }}
      />
    </View>
  );
}

/**
 * Developer mode's card: its switch, and while it is on "Load unpacked…", "Install from a file…"
 * (a `.crx`, with a Chrome that installs them) and what the last load made.
 */
function DeveloperMode({
  state,
  home,
  dispatch,
  onLoad,
  onInstall,
}: {
  state: ExtensionsState;
  home?: string;
  dispatch: Dispatch;
  onLoad: () => void;
  onInstall?: () => void;
}): React.ReactElement {
  const theme = useTheme();
  const loaded = state.loaded;
  const made = loaded?.id ? state.extensions.find((extension) => extension.id === loaded.id) : undefined;
  return (
    <View style={{ marginTop: SPACE.md }}>
      <PageCard>
        <View style={{ flexDirection: "row", alignItems: "center", gap: SPACE.lg, minHeight: 54, paddingHorizontal: SPACE.lg }}>
          <View style={{ flex: 1, gap: 1 }}>
            <Text style={{ fontSize: TYPE.body, fontWeight: "medium", color: theme.ink }}>Developer mode</Text>
            <Text style={{ fontSize: TYPE.caption, fontWeight: "medium", color: theme.mute }}>Load an unpacked extension from a folder</Text>
          </View>
          <Switch on={state.developerMode} label="Developer mode" onToggle={() => dispatch({ type: "developerMode", on: !state.developerMode })} />
        </View>
        {state.developerMode ? (
          <View
            style={{
              flexDirection: "row",
              alignItems: "center",
              gap: SPACE.lg,
              minHeight: 54,
              paddingVertical: 10,
              paddingHorizontal: SPACE.lg,
              borderTopWidth: 1,
              borderColor: theme.pageLine,
            }}
          >
            <View style={{ flex: 1, gap: 1 }}>
              {loaded ? (
                loaded.error ? (
                  <Text style={{ fontSize: TYPE.row, fontWeight: "medium", color: theme.danger }}>{`${homeShort(loaded.path, home ?? "")}: ${loaded.error}`}</Text>
                ) : (
                  <Text style={{ fontSize: TYPE.row, fontWeight: "medium", color: theme.ink }}>{`Loaded ${made?.name || loaded.id} from ${homeShort(loaded.path, home ?? "")}`}</Text>
                )
              ) : (
                <Text style={{ fontSize: TYPE.row, fontWeight: "medium", color: theme.mute }}>Pick the folder that holds its manifest.json.</Text>
              )}
            </View>
            {onInstall ? <PageButton label="Install from a file…" icon="file" height={32} onPress={onInstall} /> : null}
            <PageButton label="Load unpacked…" icon="folder-open" height={32} onPress={onLoad} />
          </View>
        ) : null}
      </PageCard>
    </View>
  );
}
