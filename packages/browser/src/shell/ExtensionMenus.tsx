/**
 * An extension's menus on the Extensions page, over the window as the other menus are
 * (`SpaceOverlays`): where it may run (when clicked, on the sites it was granted, on all sites),
 * its ⋯ (details, reload an unpacked one, remove), its details (version, id, folder, and the
 * sites granted, each withdrawn with its ×), and the question before it is removed.
 */
import { Text, View } from "@mirinjs/metal";
import type { GlassLook } from "../glass.ts";
import { accessChoices, pinnedButtons, siteOfPattern } from "../state/extensions-page.ts";
import type { Action, BrowserState, Overlay } from "../state/types.ts";
import { HEIGHT, SPACE, TYPE, useTheme } from "../theme.ts";
import { ExtensionIcon } from "./ExtensionsPage.tsx";
import { Icon } from "./icons.tsx";
import { Divider, Item, Menu, place } from "./SpaceOverlays.tsx";

type Dispatch = (action: Action) => void;

const CARD_WIDTH = 320;

export function ExtensionMenus({
  overlay,
  state,
  dispatch,
  look,
  size,
}: {
  overlay: Extract<Overlay, { kind: "extensionMenu" }>;
  state: BrowserState;
  dispatch: Dispatch;
  look: GlassLook;
  size: { width: number; height: number };
}): React.ReactElement | null {
  const theme = useTheme();
  const extension = state.extensions?.extensions.find((each) => each.id === overlay.id);
  if (!extension) return null;
  const name = extension.name || extension.id;
  const card = (rows: number): { left: number; top: number } => {
    const at = place(overlay.x, overlay.y, rows, size);
    return { left: Math.max(8, Math.min(at.left, size.width - CARD_WIDTH - 8)), top: at.top };
  };
  switch (overlay.step) {
    case "access": {
      const choices = accessChoices(extension);
      return (
        <Menu look={look} at={place(overlay.x, overlay.y, choices.length, size)} label={`${name}: where it may run`}>
          {choices.map((choice) => (
            <Item
              key={choice.access}
              label={choice.label}
              checked={extension.siteAccess === choice.access}
              onPress={() => dispatch({ type: "extensionSiteAccess", id: extension.id, access: choice.access })}
            />
          ))}
        </Menu>
      );
    }
    case "more": {
      const rows = 1 + (extension.unpacked ? 1 : 0) + (extension.canRemove ? 2 : 0);
      return (
        <Menu look={look} at={place(overlay.x, overlay.y, rows, size)} label={`${name} menu`}>
          <Item icon="info" label="Details" onPress={() => dispatch({ type: "extensionMenuStep", step: "details" })} />
          {extension.unpacked ? <Item icon="reload" label="Reload from its folder" onPress={() => dispatch({ type: "reloadExtension", id: extension.id })} /> : null}
          {extension.canRemove ? (
            <>
              <Divider />
              <Item icon="trash" danger label="Remove…" onPress={() => dispatch({ type: "extensionMenuStep", step: "remove" })} />
            </>
          ) : null}
        </Menu>
      );
    }
    case "details":
      return (
        <Menu look={look} at={card(6 + extension.sites.length)} label={`${name}: details`} width={CARD_WIDTH}>
          <View style={{ padding: 10, gap: SPACE.md }}>
            <View style={{ flexDirection: "row", alignItems: "center", gap: SPACE.md }}>
              <ExtensionIcon icon={extension.icon} size={32} on={extension.enabled} />
              <View style={{ flex: 1, minWidth: 0, gap: 1 }}>
                <Text numberOfLines={1} style={{ fontSize: TYPE.body, fontWeight: "semibold", color: theme.ink }}>
                  {name}
                </Text>
                <Text numberOfLines={1} style={{ fontSize: TYPE.caption, color: theme.mute }}>
                  {extension.version ? `Version ${extension.version}` : "No version"}
                </Text>
              </View>
            </View>
            <Fact label="ID" value={extension.id} />
            {extension.unpacked && extension.path ? <Fact label="Folder" value={extension.path} /> : null}
            <View style={{ gap: 2 }}>
              <Text style={{ fontSize: TYPE.caption, fontWeight: "semibold", color: theme.mute }}>Sites it was granted</Text>
              {extension.sites.length === 0 ? (
                <Text style={{ fontSize: TYPE.row, color: theme.ink }}>None</Text>
              ) : (
                extension.sites.map((site) => (
                  <View key={site} style={{ flexDirection: "row", alignItems: "center", gap: SPACE.sm, height: HEIGHT.menu }}>
                    <Icon name="globe" size={14} color={theme.mute} />
                    <View style={{ flex: 1 }}>
                      <Text numberOfLines={1} style={{ fontSize: TYPE.row, color: theme.ink }}>
                        {siteOfPattern(site)}
                      </Text>
                    </View>
                    {extension.siteAccessChangeable ? (
                      <View
                        accessibilityRole="button"
                        accessibilityLabel={`Withdraw ${siteOfPattern(site)}`}
                        onPress={() => dispatch({ type: "extensionSite", id: extension.id, site, granted: false })}
                        style={{ width: 24, height: 24, flexShrink: 0, borderRadius: 12, alignItems: "center", justifyContent: "center", hoverBackgroundColor: theme.panelHover }}
                      >
                        <Icon name="close" size={13} color={theme.mute} />
                      </View>
                    ) : null}
                  </View>
                ))
              )}
            </View>
          </View>
        </Menu>
      );
    case "remove":
      return (
        <Menu look={look} at={card(3)} label={`Remove ${name}?`} width={CARD_WIDTH}>
          <View style={{ padding: 10, gap: SPACE.md }}>
            <Text style={{ fontSize: TYPE.body, fontWeight: "semibold", color: theme.ink }}>{`Remove “${name}”?`}</Text>
            <Text style={{ fontSize: TYPE.row, color: theme.mute }}>
              {extension.unpacked ? "Its folder stays where it is; load it again any time." : "It goes from Toasti, with what it kept."}
            </Text>
            <View style={{ flexDirection: "row", gap: SPACE.sm, justifyContent: "flex-end" }}>
              <MenuButton label="Cancel" onPress={() => dispatch({ type: "closeOverlay" })} />
              <MenuButton label="Remove" danger onPress={() => dispatch({ type: "removeExtension", id: extension.id })} />
            </View>
          </View>
        </Menu>
      );
    default:
      return null;
  }
}

function Fact({ label, value }: { label: string; value: string }): React.ReactElement {
  const theme = useTheme();
  return (
    <View style={{ gap: 1 }}>
      <Text style={{ fontSize: TYPE.caption, fontWeight: "semibold", color: theme.mute }}>{label}</Text>
      <Text numberOfLines={1} style={{ fontSize: TYPE.row, color: theme.ink }}>
        {value}
      </Text>
    </View>
  );
}

function MenuButton({ label, danger = false, onPress }: { label: string; danger?: boolean; onPress: () => void }): React.ReactElement {
  const theme = useTheme();
  return (
    <View
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      style={{ height: 32, paddingHorizontal: 14, borderRadius: 16, justifyContent: "center", backgroundColor: danger ? theme.dangerFill : theme.panelHover }}
    >
      <Text style={{ fontSize: TYPE.row, fontWeight: "semibold", color: danger ? "#FFFFFF" : theme.ink }}>{label}</Text>
    </View>
  );
}

/**
 * The pinned extensions' buttons in the site controls (pinned on the Extensions page, kept in
 * `prefs.pinnedExtensions`): each runs on the shown page as its toolbar button would, its popup
 * in a Glance. Nothing when none is pinned, on, with a button.
 */
export function PinnedExtensions({ state, dispatch }: { state: BrowserState; dispatch: Dispatch }): React.ReactElement | null {
  const theme = useTheme();
  const buttons = pinnedButtons(state.extensions?.extensions ?? [], state.prefs.pinnedExtensions);
  if (buttons.length === 0) return null;
  return (
    <View style={{ gap: SPACE.xs }}>
      <Text style={{ fontSize: TYPE.caption, fontWeight: "semibold", color: theme.mute }}>Extensions</Text>
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
        {buttons.map((extension) => (
          <View
            key={extension.id}
            accessibilityRole="button"
            accessibilityLabel={extension.action?.title || extension.name}
            onPress={() => {
              dispatch({ type: "closeOverlay" });
              dispatch({ type: "runExtension", id: extension.id });
            }}
            style={{
              flexDirection: "row",
              alignItems: "center",
              gap: 6,
              height: 32,
              flexShrink: 1,
              paddingLeft: 7,
              paddingRight: SPACE.md,
              borderRadius: 16,
              backgroundColor: theme.panelHover,
              hoverBackgroundColor: theme.fieldHover,
            }}
          >
            <ExtensionIcon icon={extension.icon} size={18} />
            <Text numberOfLines={1} style={{ fontSize: TYPE.caption, fontWeight: "semibold", color: theme.ink }}>
              {extension.action?.title || extension.name}
            </Text>
          </View>
        ))}
      </View>
    </View>
  );
}
