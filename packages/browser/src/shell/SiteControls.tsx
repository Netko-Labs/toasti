/**
 * The site controls (the SiteControls board): a popover under the address's
 * button with the page's site and connection, four quick actions, its zoom,
 * what the site may do (Ask, Allowed, Blocked), and its cookies and data with
 * Clear. Chrome answers what it shows (docs/bridge.md, "Site controls";
 * `state/site.ts`); the shell's state holds only that it is open
 * (`overlay.kind === "siteControls"`), so Escape and a press outside close it
 * as they do the other menus (`SpaceOverlays`' scrim). "All site settings"
 * at their foot opens Settings › Sites, with a Chrome that lists sites.
 */
import { Text, View } from "@mirinjs/metal";
import { useEffect, useState } from "react";
import type { SitePermission, SiteSetting } from "../bridge/protocol.ts";
import type { GlassLook } from "../glass.ts";
import type { Platform } from "../platform.ts";
import { shortcutLabel } from "../platform.ts";
import { cleanLink } from "../state/clean-link.ts";
import { showAddress } from "../state/address.ts";
import {
  hasSiteControls,
  kindLook,
  securityLabel,
  settingLabel,
  shownPermissions,
  type Sites,
  siteDataLine,
  type SiteView,
  stubSiteView,
} from "../state/site.ts";
import type { Action, BrowserState, Tab } from "../state/types.ts";
import { RADIUS, SHADOW, SPACE, TYPE, type Theme, useTheme } from "../theme.ts";
import { useCopy } from "./clipboard.ts";
import { Icon, type IconName, isIconName } from "./icons.tsx";
import { PinnedExtensions } from "./ExtensionMenus.tsx";
import { Favicon, GlassTint } from "./parts.tsx";

type Dispatch = (action: Action) => void;

export const SITE_CONTROLS_WIDTH = 340;
/** Kept this far from the window's edges. */
const EDGE = 8;

/** What Chrome can do here: each part shows only when its commands reach this Chrome (its `hello`). */
export interface SiteAbilities {
  zoom: boolean;
  site: boolean;
  duplicate: boolean;
  /** Settings › Sites exists to go to (the Chrome's `sites`). */
  allSites?: boolean;
}

export function SiteControls({
  tab,
  view,
  at,
  window,
  abilities,
  platform,
  look,
  dispatch,
  extensions = null,
}: {
  /** The pinned extensions' buttons (`ExtensionMenus.tsx`), under the quick actions. */
  extensions?: React.ReactNode;
  tab: Tab;
  /** Chrome's answer for the tab, or null while it is asked. */
  view: SiteView | null;
  /** Under the address's button, in the window. */
  at: { x: number; y: number };
  window: { width: number; height: number };
  abilities: SiteAbilities;
  platform: Platform;
  look: GlassLook;
  dispatch: Dispatch;
}): React.ReactElement {
  const theme = useTheme();
  const left = Math.max(EDGE, Math.min(at.x, window.width - SITE_CONTROLS_WIDTH - EDGE));
  const top = Math.max(EDGE, at.y);
  const host = showAddress(tab.url)?.host ?? tab.url;
  const info = view?.info ?? null;
  // The site Chrome groups data by, or the page's host while it is asked.
  const site = info?.site || host;
  const permissions = info && abilities.site ? shownPermissions(info) : [];
  return (
    <View
      accessibilityRole="dialog"
      accessibilityLabel={`Site controls for ${site}`}
      occlude
      material={look.material}
      materialTint={look.materialTint}
      style={{
        position: "absolute",
        left,
        top,
        width: SITE_CONTROLS_WIDTH,
        maxHeight: Math.max(200, window.height - top - EDGE),
        overflow: "scroll",
        padding: 14,
        gap: SPACE.md,
        borderRadius: RADIUS.sheet - 6,
        borderWidth: 1,
        borderColor: theme.popLine,
        backgroundColor: look.solid,
        shadow: SHADOW.sheet,
      }}
    >
      <GlassTint color={look.tint} radius={RADIUS.sheet - 7} />
      <Heading tab={tab} site={site} view={view} />
      <QuickActions tab={tab} abilities={abilities} platform={platform} dispatch={dispatch} />
      {extensions}
      {abilities.zoom ? <Zoom tab={tab} dispatch={dispatch} /> : null}
      {permissions.length > 0 ? <Permissions tab={tab} permissions={permissions} dispatch={dispatch} /> : null}
      {info && abilities.site && info.site !== "" ? (
        <>
          <Line />
          <SiteData tab={tab} line={siteDataLine(view?.data ?? null)} empty={view?.data ? view.data.cookies === 0 && view.data.bytes === 0 : true} dispatch={dispatch} />
        </>
      ) : null}
      {abilities.allSites ? (
        <>
          <Line />
          <AllSites dispatch={dispatch} />
        </>
      ) : null}
    </View>
  );
}

/** The site and its connection: a lock in green when it is secure, a warning otherwise. */
function Heading({ tab, site, view }: { tab: Tab; site: string; view: SiteView | null }): React.ReactElement {
  const theme = useTheme();
  const level = view?.info.connection.level ?? tab.security;
  const label = securityLabel(level) ?? (level === "local" ? "A page on this computer" : "Checking the connection…");
  const secure = level === "secure";
  const tone = secure ? theme.good : level === "insecure" || level === "dangerous" ? theme.danger : theme.mute;
  return (
    <View style={{ flexDirection: "row", alignItems: "center", gap: 10 }}>
      <Favicon favicon={tab.favicon} size={28} />
      <View style={{ flex: 1, minWidth: 0, gap: 1 }}>
        <Text numberOfLines={1} style={{ fontSize: TYPE.body, fontWeight: "semibold", color: theme.ink }}>
          {site}
        </Text>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 5 }}>
          <Icon name={secure ? "lock" : "warning"} size={11} color={tone} weight="bold" />
          <Text numberOfLines={1} style={{ fontSize: TYPE.caption, fontWeight: "medium", color: secure ? theme.mute : tone }}>
            {label}
          </Text>
        </View>
      </View>
    </View>
  );
}

/** Copy a clean link, Find, Duplicate, View source: four tiles of what this page can do now. */
function QuickActions({
  tab,
  abilities,
  platform,
  dispatch,
}: {
  tab: Tab;
  abilities: SiteAbilities;
  platform: Platform;
  dispatch: Dispatch;
}): React.ReactElement {
  const copy = useCopy();
  const [copied, setCopied] = useState(false);
  return (
    <View style={{ flexDirection: "row", gap: 6 }}>
      <Tile
        icon={copied ? "check" : "link"}
        label={copied ? "Copied" : "Copy link"}
        hint="Copy a clean link, without trackers"
        onPress={() => {
          copy(cleanLink(tab.url));
          setCopied(true);
          setTimeout(() => setCopied(false), 1500);
        }}
      />
      <Tile icon="search" label="Find" hint={`Find on page (${shortcutLabel(platform, "F")})`} onPress={() => {
          dispatch({ type: "closeOverlay" });
          dispatch({ type: "openFind" });
        }} />
      {abilities.duplicate ? (
        <Tile icon="copy" label="Duplicate" hint="Open a copy of this tab" onPress={() => dispatch({ type: "duplicateTab", tab: tab.id })} />
      ) : null}
      <Tile icon="code" label="Source" hint="View the page's source in a new tab" onPress={() => dispatch({ type: "go", text: `view-source:${tab.url}`, newTab: true })} />
    </View>
  );
}

function Tile({ icon, label, hint, onPress }: { icon: IconName; label: string; hint: string; onPress: () => void }): React.ReactElement {
  const theme = useTheme();
  return (
    <View
      accessibilityRole="button"
      accessibilityLabel={hint}
      onPress={onPress}
      style={{
        flex: 1,
        height: 62,
        borderRadius: RADIUS.card,
        alignItems: "center",
        justifyContent: "center",
        gap: 6,
        backgroundColor: theme.panelHover,
        hoverBackgroundColor: theme.fieldHover,
      }}
    >
      <Icon name={icon} size={20} color={theme.ink} weight={icon === "check" ? "bold" : "regular"} />
      <Text style={{ fontSize: 11, fontWeight: "semibold", color: theme.mute }}>{label}</Text>
    </View>
  );
}

/** Zoom out, the percent (in the accent when it isn't 100), zoom in, and Reset. */
function Zoom({ tab, dispatch }: { tab: Tab; dispatch: Dispatch }): React.ReactElement {
  const theme = useTheme();
  const zoom = tab.zoom ?? 100;
  return (
    <View
      style={{
        flexDirection: "row",
        alignItems: "center",
        gap: 6,
        height: 40,
        paddingLeft: 14,
        paddingRight: 6,
        borderRadius: RADIUS.pill,
        backgroundColor: theme.panelHover,
      }}
    >
      <View style={{ flex: 1 }}>
        <Text style={{ fontSize: TYPE.row, fontWeight: "medium", color: theme.ink }}>Zoom</Text>
      </View>
      <Round icon="minus" label="Zoom out" enabled={zoom > 25} onPress={() => dispatch({ type: "zoom", tab: tab.id, how: "out" })} />
      <View style={{ width: 44, alignItems: "center" }}>
        <Text style={{ fontSize: TYPE.row, fontWeight: "semibold", color: zoom === 100 ? theme.ink : theme.accentInk }}>{`${zoom}%`}</Text>
      </View>
      <Round icon="plus" label="Zoom in" enabled={zoom < 500} onPress={() => dispatch({ type: "zoom", tab: tab.id, how: "in" })} />
      <View style={{ width: 1, height: 16, backgroundColor: theme.line }} />
      <View
        accessibilityRole="button"
        accessibilityLabel="Reset zoom"
        accessibilityState={{ disabled: zoom === 100 }}
        onPress={zoom === 100 ? undefined : () => dispatch({ type: "zoom", tab: tab.id, how: "reset" })}
        style={{
          height: 28,
          paddingHorizontal: SPACE.sm,
          borderRadius: RADIUS.pill,
          justifyContent: "center",
          hoverBackgroundColor: zoom === 100 ? undefined : theme.fieldHover,
          opacity: zoom === 100 ? 0.5 : 1,
        }}
      >
        <Text style={{ fontSize: TYPE.caption, fontWeight: "semibold", color: theme.mute }}>Reset</Text>
      </View>
    </View>
  );
}

function Round({ icon, label, enabled, onPress }: { icon: IconName; label: string; enabled: boolean; onPress: () => void }): React.ReactElement {
  const theme = useTheme();
  return (
    <View
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled: !enabled }}
      onPress={enabled ? onPress : undefined}
      style={{
        width: 28,
        height: 28,
        flexShrink: 0,
        borderRadius: RADIUS.pill,
        alignItems: "center",
        justifyContent: "center",
        hoverBackgroundColor: enabled ? theme.fieldHover : undefined,
        opacity: enabled ? 1 : 0.4,
      }}
    >
      <Icon name={icon} size={14} color={theme.ink} />
    </View>
  );
}

/**
 * "This site can use": each kind with its setting on a chip; a press on the chip lays out the
 * settings it takes (and "Default" when the site has its own rule) under its row.
 */
function Permissions({ tab, permissions, dispatch }: { tab: Tab; permissions: SitePermission[]; dispatch: Dispatch }): React.ReactElement {
  const theme = useTheme();
  const [open, setOpen] = useState<string | null>(null);
  return (
    <View>
      <View style={{ marginBottom: 2 }}>
        <Text style={{ fontSize: TYPE.caption, fontWeight: "semibold", color: theme.mute }}>This site can use</Text>
      </View>
      {permissions.map((permission) => (
        <PermissionRow
          key={permission.kind}
          permission={permission}
          open={open === permission.kind}
          toggle={() => setOpen((was) => (was === permission.kind ? null : permission.kind))}
          set={(setting) => {
            setOpen(null);
            dispatch({ type: "setSitePermission", tab: tab.id, kind: permission.kind, setting });
          }}
        />
      ))}
    </View>
  );
}

function settingTone(theme: Theme, setting: SiteSetting): string {
  return setting === "allow" ? theme.good : setting === "block" ? theme.danger : theme.ink;
}

function PermissionRow({
  permission,
  open,
  toggle,
  set,
}: {
  permission: SitePermission;
  open: boolean;
  toggle: () => void;
  set: (setting: SiteSetting | "default") => void;
}): React.ReactElement {
  const theme = useTheme();
  const look = kindLook(permission.kind);
  const icon: IconName = isIconName(look.icon) ? look.icon : "sliders";
  return (
    <View>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 10, height: 38 }}>
        <Icon name={icon} size={17} color={theme.mute} />
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text numberOfLines={1} style={{ fontSize: TYPE.row, fontWeight: "medium", color: theme.ink }}>
            {look.label}
          </Text>
        </View>
        <PermissionChip label={look.label} setting={permission.setting} managed={permission.managed} open={open} toggle={toggle} />
      </View>
      {open ? <PermissionChoices options={permission.options} setting={permission.setting} own={permission.site} set={set} /> : null}
    </View>
  );
}

/**
 * A permission's setting on a chip (Ask, Allowed in green, Blocked in red); a press opens its
 * choices (`PermissionChoices`). A policy's shows a lock and doesn't open. The site controls'
 * rows and Settings › Sites draw the same one.
 */
export function PermissionChip({
  label,
  setting,
  managed = false,
  open,
  toggle,
}: {
  /** The kind's name, for the screen reader. */
  label: string;
  setting: SiteSetting;
  managed?: boolean;
  open: boolean;
  toggle: () => void;
}): React.ReactElement {
  const theme = useTheme();
  const shown = settingLabel(setting);
  return (
    <View
      accessibilityRole="button"
      accessibilityLabel={managed ? `${label}: ${shown}, set by your organization` : `${label}: ${shown}`}
      accessibilityState={{ disabled: managed, expanded: open }}
      onPress={managed ? undefined : toggle}
      style={{
        flexDirection: "row",
        alignItems: "center",
        gap: 3,
        height: 24,
        paddingLeft: 10,
        paddingRight: managed ? 10 : 7,
        flexShrink: 0,
        borderRadius: RADIUS.pill,
        backgroundColor: open ? theme.accentWash : theme.panelHover,
        hoverBackgroundColor: managed ? undefined : theme.fieldHover,
      }}
    >
      {managed ? <Icon name="lock" size={11} color={theme.mute} weight="bold" /> : null}
      <Text style={{ fontSize: TYPE.caption, fontWeight: "semibold", color: settingTone(theme, setting) }}>{shown}</Text>
      {managed ? null : <Icon name={open ? "up" : "chevronDown"} size={12} color={theme.mute} weight="bold" />}
    </View>
  );
}

/** The settings a permission takes, the one it has washed; "Default" when the site has a rule of its own. */
export function PermissionChoices({
  options,
  setting,
  own,
  set,
}: {
  options: readonly SiteSetting[];
  setting: SiteSetting;
  own: boolean;
  set: (setting: SiteSetting | "default") => void;
}): React.ReactElement {
  return (
    <View style={{ flexDirection: "row", justifyContent: "flex-end", gap: 4, paddingBottom: 6 }}>
      {options.map((option) => (
        <Choice key={option} label={settingLabel(option)} on={option === setting} onPress={() => set(option)} />
      ))}
      {own ? <Choice label="Default" on={false} onPress={() => set("default")} /> : null}
    </View>
  );
}

function Choice({ label, on, onPress }: { label: string; on: boolean; onPress: () => void }): React.ReactElement {
  const theme = useTheme();
  return (
    <View
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ selected: on }}
      onPress={onPress}
      style={{
        height: 26,
        paddingHorizontal: 11,
        borderRadius: RADIUS.pill,
        justifyContent: "center",
        backgroundColor: on ? theme.accentWash : undefined,
        hoverBackgroundColor: on ? undefined : theme.panelHover,
      }}
    >
      <Text style={{ fontSize: TYPE.caption, fontWeight: "semibold", color: on ? theme.accentInk : theme.mute }}>{label}</Text>
    </View>
  );
}

/** Cookies and site data, counted by Chrome, with Clear. */
function SiteData({ tab, line, empty, dispatch }: { tab: Tab; line: string; empty: boolean; dispatch: Dispatch }): React.ReactElement {
  const theme = useTheme();
  return (
    <View style={{ flexDirection: "row", alignItems: "center", gap: 10 }}>
      <Icon name="cookie" size={17} color={theme.mute} />
      <View style={{ flex: 1, minWidth: 0, gap: 1 }}>
        <Text style={{ fontSize: TYPE.row, fontWeight: "medium", color: theme.ink }}>Cookies and site data</Text>
        <Text numberOfLines={1} style={{ fontSize: TYPE.caption, fontWeight: "medium", color: theme.mute }}>
          {line}
        </Text>
      </View>
      <View
        accessibilityRole="button"
        accessibilityLabel="Clear this site's data"
        accessibilityState={{ disabled: empty }}
        onPress={empty ? undefined : () => dispatch({ type: "clearSite", tab: tab.id })}
        style={{
          height: 28,
          paddingHorizontal: SPACE.md,
          borderRadius: RADIUS.pill,
          justifyContent: "center",
          flexShrink: 0,
          backgroundColor: theme.panelHover,
          hoverBackgroundColor: empty ? undefined : theme.fieldHover,
          opacity: empty ? 0.5 : 1,
        }}
      >
        <Text style={{ fontSize: TYPE.caption, fontWeight: "semibold", color: theme.ink }}>Clear</Text>
      </View>
    </View>
  );
}

/** "All site settings": Settings › Sites, in its own tab. */
function AllSites({ dispatch }: { dispatch: Dispatch }): React.ReactElement {
  const theme = useTheme();
  return (
    <View
      accessibilityRole="button"
      accessibilityLabel="All site settings"
      onPress={() => {
        dispatch({ type: "closeOverlay" });
        dispatch({ type: "openPage", page: "settings", section: "sites" });
      }}
      style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", height: 28 }}
    >
      <Text style={{ fontSize: TYPE.row, fontWeight: "medium", color: theme.accentInk }}>All site settings</Text>
      <Icon name="chevronRight" size={14} color={theme.accentInk} />
    </View>
  );
}

function Line(): React.ReactElement {
  const theme = useTheme();
  return <View style={{ height: 1, backgroundColor: theme.line }} />;
}

/**
 * The site controls over the window while they are open: Chrome's answer for the shown tab (or the
 * stub's stand-in), and a press outside them closes them.
 */
export function SiteControlsLayer({
  state,
  tab,
  sites,
  features,
  platform,
  look,
  dispatch,
}: {
  state: BrowserState;
  tab: Tab | null;
  sites: Sites;
  /** What this Chrome takes (its `hello`); null for the stub, which shows everything. */
  features: ReadonlySet<string> | null;
  platform: Platform;
  look: GlassLook;
  dispatch: Dispatch;
}): React.ReactElement | null {
  const [size, setSize] = useState({ width: 1200, height: 800 });
  const overlay = state.overlay;
  const open = overlay?.kind === "siteControls" && hasSiteControls(tab);
  // Chrome is asked as they open, and again when the page goes elsewhere under them.
  const asking = open && features !== null && tab ? `${tab.id} ${tab.url}` : null;
  useEffect(() => {
    if (asking !== null && tab) dispatch({ type: "askSite", tab: tab.id });
    // biome-ignore lint/correctness/useExhaustiveDependencies: asked again only when the tab or its page changes
  }, [asking]);
  if (overlay?.kind !== "siteControls" || !tab || !open) return null;
  const view = features === null ? stubSiteView(tab) : (sites.get(tab.id) ?? null);
  const can = (feature: string): boolean => features === null || features.has(feature);
  return (
    <View
      onLayout={(bounds) => setSize((was) => (was.width === bounds.width && was.height === bounds.height ? was : bounds))}
      style={{ position: "absolute", top: 0, left: 0, right: 0, bottom: 0 }}
    >
      <View
        accessibilityLabel="Close"
        onPress={() => dispatch({ type: "closeOverlay" })}
        style={{ position: "absolute", top: 0, left: 0, right: 0, bottom: 0 }}
      />
      <SiteControls
        tab={tab}
        view={view}
        at={{ x: overlay.x, y: overlay.y }}
        window={size}
        abilities={{ zoom: can("zoom"), site: can("site"), duplicate: can("duplicate"), allSites: can("sites") }}
        platform={platform}
        look={look}
        dispatch={dispatch}
        extensions={<PinnedExtensions state={state} dispatch={dispatch} />}
      />
    </View>
  );
}
