// conventions: >300 lines — every Settings section as data; split when next touched
/**
 * Settings (`toasti:settings`, ❖,; the high-fidelity canvas's Settings and
 * SettingsLight boards): the sections the alpha backs with real behaviour,
 * as rows of controls, searched across all of them. A row is here only if
 * it works, and a section that would be empty is left out (Bookmarks,
 * Extensions, Sites and Languages wait for Chrome's; Passwords has nothing
 * behind it yet). The view (`shell/SettingsPage.tsx`) draws these.
 */
import {
  addLanguage,
  type ChromeSettings,
  type LanguageInfo,
  type LanguagesState,
  moveLanguage,
  removeLanguage,
  type SiteEntry,
  type SitePermissionRule,
  sortedSites,
  spellCheckable,
} from "./chrome-settings.ts";
import { formatBytes, kindLook, settingLabel } from "./site.ts";
import { tintName } from "../glass.ts";
import { PALETTE } from "../palette.ts";
import { type Platform, ctrlShiftLabel, hasPageTools, shiftShortcutLabel, shortcutLabel, spaceKeyLabel, supportsLiquidGlass } from "../platform.ts";
import type { ClearSince, ClearWhat, SiteSetting } from "../bridge/protocol.ts";
import type { IconName } from "../shell/icons.tsx";
import { VERSION } from "../version.ts";
import type { BookmarkTree } from "./bookmarks.ts";
import type { ExtensionsState } from "./extensions.ts";
import { homeShort } from "./folders.ts";
import { newBookmarkFolder } from "./library.ts";
import { folderList, totalBookmarks } from "./library-page.ts";
import { ENGINES, type EngineId } from "./search.ts";
import { NARROW_SIDEBAR, WIDE_SIDEBAR } from "./sidebar-width.ts";
import { engineId } from "./engine-tabs.ts";
import {
  type Action,
  type BrowserState,
  type CleanupAfter,
  type ContrastSetting,
  DEFAULT_PREFS,
  type MotionSetting,
  type SidebarSide,
  type TabRows,
  type ThemeSetting,
} from "./types.ts";

export type SectionId =
  | "appearance"
  | "tabs"
  | "search"
  | "spaces"
  | "privacy"
  | "sites"
  | "shortcuts"
  | "downloads"
  | "languages"
  | "import"
  | "bookmarks"
  | "extensions"
  | "agents"
  | "system"
  | "about";

/** What a press does: one action, a few in order, or a call of the page's own. */
export type Press = Action | Action[] | (() => void);

export type Control =
  | { kind: "switch"; on: boolean; action: Press }
  | { kind: "choice"; options: { id: string; label: string }[]; value: string | null; pick: (id: string) => Action }
  /** Theme thumbnails: Auto (half and half), Light and Dark, drawn as the window. */
  | { kind: "themes"; value: ThemeSetting; pick: (id: ThemeSetting) => Action }
  /** Colour swatches: each option's colour by day and after dark. */
  | { kind: "swatches"; options: { id: string; label: string; light: string; dark: string }[]; value: string; pick: (id: string) => Action }
  /** A row of pill chips, the one picked washed in the accent. */
  | { kind: "chips"; options: { id: string; label: string }[]; value: string; pick: (id: string) => Action }
  | { kind: "radio"; on: boolean; action: Action }
  /** `confirm`: the label its first press turns it into; the second press does it. */
  | { kind: "button"; label: string; action: Press; danger?: boolean; confirm?: string }
  | { kind: "text"; text: string }
  /** Small round icon buttons side by side (a language's up, down and remove). */
  | { kind: "actions"; items: { icon: IconName; label: string; press: Press; disabled?: boolean }[] }
  /** The pill search field, filtering a list on the page (its rows drawn bare). */
  | { kind: "search"; value: string; hint: string; change: (text: string) => void }
  /**
   * A site's permission, as the site controls draw it: its setting on a chip that opens its
   * choices, and Default (`shell/SiteControls.tsx`, `PermissionChip`, `PermissionChoices`).
   */
  | { kind: "permission"; setting: SiteSetting; options: SiteSetting[]; set: (setting: SiteSetting | "default") => void }
  | { kind: "none" };

export interface Row {
  id: string;
  name: string;
  note?: string;
  control: Control;
  /** An icon's name drawn before the name, the row set in under the one before it (a site's permission). */
  icon?: string;
}

export interface Group {
  title: string;
  rows: Row[];
  /** Drawn without a card: its rows' controls alone (the theme thumbnails). */
  bare?: boolean;
}

export interface Section {
  id: SectionId;
  name: string;
  /** Its icon (`shell/icons.tsx`). */
  icon: IconName;
  groups: Group[];
}

/** An agent's grant as Settings › Agents lists it (`agents/consent.ts`). */
export interface AgentGrant {
  key: string;
  name: string;
  program: string | null;
  scopes: string[];
  since: string;
  revoke: () => void;
}

export interface SettingsContext {
  platform: Platform;
  /** The desktop's high contrast (the portal's), or null when it doesn't say. */
  desktopContrast?: boolean | null;
  /** What Chrome can do that Settings asks it to (the bridge's `hello` features); none without Chrome. */
  features: ReadonlySet<string>;
  /** The agents allowed in (null when agents aren't running: no Chrome). */
  agents: AgentGrant[] | null;
  /** Chromium's version, for About. */
  chromium: string;
  /** Ask Chrome to clear browsing data (the bridge's `clearData`). */
  clearData?: (what: ClearWhat[], since: ClearSince) => void;
  /** Where Chrome saves downloads (the bridge's `downloadFolder`), once it has said. */
  downloadFolder?: { path: string; managed: boolean };
  /** Tell Chrome to save downloads in another folder (the bridge's `downloadFolder`). */
  setDownloadFolder?: (path: string) => void;
  /** Opens the folder picker for downloads (the Settings page's own). */
  chooseDownloadFolder?: () => void;
  /** Sites, languages and "ask where to save", from Chrome (`useChromeSettings`); none without Chrome. */
  chrome?: ChromeSettings;
  /** The home folder, shown as `~`. */
  home?: string;
  /** Where the settings file is (Settings › System). */
  settingsFile?: string;
  /** What the page itself holds while it is open: the sites' search, the language being looked for. */
  local?: SettingsLocal;
  setLocal?: (change: Partial<SettingsLocal>) => void;
}

/** The page's own state for Sites and Languages: a search, and the "Add a language" list while open (its words). */
export interface SettingsLocal {
  siteQuery: string;
  adding: string | null;
}

export const NO_LOCAL: SettingsLocal = { siteQuery: "", adding: null };

const SIDES: { id: SidebarSide; label: string }[] = [
  { id: "left", label: "Left" },
  { id: "right", label: "Right" },
];

const WIDTHS: { id: string; label: string; width: number | null }[] = [
  { id: "auto", label: "Automatic", width: null },
  { id: "narrow", label: "Narrow", width: NARROW_SIDEBAR },
  { id: "wide", label: "Wide", width: WIDE_SIDEBAR },
];

const CONTRASTS: { id: ContrastSetting; label: string }[] = [
  { id: "system", label: "System" },
  { id: "high", label: "On" },
  { id: "standard", label: "Off" },
];

const CLEANUPS: { id: CleanupAfter; label: string }[] = [
  { id: "off", label: "Off" },
  { id: "12h", label: "12 h" },
  { id: "1d", label: "1 day" },
  { id: "1w", label: "1 week" },
];

/** The licences About lists: what Toasti is and what it ships. */
export const LICENCES: { name: string; licence: string }[] = [
  { name: "Toasti", licence: "MIT" },
  { name: "Chromium", licence: "BSD-3-Clause, with its third-party notices" },
  { name: "mirin and sumi (the window's drawing)", licence: "MIT, Apache-2.0" },
  { name: "Bricolage Grotesque", licence: "SIL Open Font License 1.1" },
  { name: "Phosphor Icons", licence: "MIT" },
];

/** Each section's icon (`shell/icons.tsx`, Phosphor's). */
const ICONS: Record<SectionId, IconName> = {
  appearance: "palette",
  tabs: "tabs",
  search: "magnifying-glass",
  spaces: "cards",
  privacy: "shield-check",
  sites: "globe",
  languages: "translate",
  shortcuts: "keyboard",
  downloads: "download-simple",
  import: "export",
  bookmarks: "bookmark-simple",
  extensions: "puzzle-piece",
  agents: "robot",
  system: "cpu",
  about: "info",
};

const section = (id: SectionId, name: string, groups: Group[]): Section => ({ id, name, icon: ICONS[id], groups });

/** What the high contrast row says System is following. */
function contrastNote(desktop: boolean | null | undefined): string {
  const said = desktop === true ? "on" : desktop === false ? "off" : "not told";
  return `In Dark: a Sky active row with black words, and white lines. System follows the desktop (${said}).`;
}

const ROWS: { id: TabRows; label: string }[] = [
  { id: "snug", label: "Snug" },
  { id: "roomy", label: "Roomy" },
  { id: "large", label: "Large" },
];

const MOTIONS: { id: MotionSetting; label: string }[] = [
  { id: "full", label: "Full" },
  { id: "reduced", label: "Reduced" },
];

const setPrefs = (prefs: Partial<BrowserState["prefs"]>): Action => ({ type: "setPrefs", prefs });

function appearance(state: BrowserState, context: SettingsContext): Section {
  const prefs = state.prefs;
  const material = !state.glass.on ? "solid"
    : context.platform === "mac" && supportsLiquidGlass && state.glass.macStyle !== "frosted" ? "Liquid Glass" : "frosted";
  return section("appearance", "Appearance", [
    {
      title: "Theme",
      bare: true,
      rows: [
        {
          id: "theme",
          name: "Theme",
          note: "Auto follows the desktop. Sites that support it are told Dark too.",
          control: { kind: "themes", value: state.theme, pick: (id) => ({ type: "setTheme", theme: id }) },
        },
      ],
    },
    {
      title: "Colour",
      rows: [
        {
          id: "accent",
          name: "Accent",
          note: "Default for Spaces without their own accent.",
          control: {
            kind: "swatches",
            options: PALETTE.map((entry) => ({ id: entry.id, label: entry.name, light: entry.control, dark: entry.dark })),
            value: prefs.accent,
            pick: (id) => setPrefs({ accent: id }),
          },
        },
        {
          id: "contrast",
          name: "High contrast",
          note: contrastNote(context.desktopContrast),
          control: { kind: "choice", options: CONTRASTS, value: prefs.contrast, pick: (id) => setPrefs({ contrast: id as ContrastSetting }) },
        },
        {
          id: "classic",
          name: "Classic",
          note: "Tostada off everywhere: the new tab page, first run and About.",
          control: { kind: "switch", on: prefs.classic, action: setPrefs({ classic: !prefs.classic }) },
        },
      ],
    },
    {
      title: "Sidebar",
      rows: [
        {
          id: "sidebarSide",
          name: "Side",
          note: "Pinned or floating out. The window's controls go with it.",
          control: { kind: "choice", options: SIDES, value: prefs.sidebarSide, pick: (id) => setPrefs({ sidebarSide: id as SidebarSide }) },
        },
        {
          id: "sidebarWidth",
          name: "Width",
          note: `Or drag the sidebar's edge; double-click it for Automatic.${prefs.sidebarWidth === null ? "" : ` Now ${prefs.sidebarWidth} px.`}`,
          control: {
            kind: "choice",
            options: WIDTHS,
            value: WIDTHS.find((entry) => entry.width === prefs.sidebarWidth)?.id ?? null,
            pick: (id) => setPrefs({ sidebarWidth: WIDTHS.find((entry) => entry.id === id)?.width ?? null }),
          },
        },
        {
          id: "glass",
          name: "Default colour and glass",
          note: `${tintName(state.glass.tint)}, ${material}`,
          control: { kind: "button", label: "Customize…", action: { type: "customize", open: true } },
        },
        {
          id: "compact",
          name: "Compact mode",
          note: "Hide the sidebar; it peeks out at the window's edge",
          control: { kind: "switch", on: state.sidebar !== "pinned", action: { type: "toggleSidebar" } },
        },
      ],
    },
    {
      title: "Comfort",
      rows: [
        {
          id: "tabRows",
          name: "Tab rows",
          note: "Snug fits more tabs in the sidebar; Large has bigger words",
          control: { kind: "choice", options: ROWS, value: prefs.tabRows, pick: (id) => setPrefs({ tabRows: id as TabRows }) },
        },
        {
          id: "motion",
          name: "Motion",
          note: "Reduced: the sidebar comes and goes at once, without sliding",
          control: { kind: "choice", options: MOTIONS, value: prefs.motion, pick: (id) => setPrefs({ motion: id as MotionSetting }) },
        },
      ],
    },
  ]);
}

/** The tabs Toasti could put to sleep: Chrome's, not shown, not playing, not asleep. */
export function sleepyTabs(state: BrowserState): string[] {
  const shown = state.spaces.find((space) => space.id === state.space)?.active;
  return state.spaces.flatMap((space) =>
    space.tabs.filter((tab) => tab.id !== shown && engineId(tab.id) !== null && tab.sleep !== "discarded" && !tab.audible).map((tab) => tab.id),
  );
}

function tabs(state: BrowserState, context: SettingsContext): Section {
  const sleepy = sleepyTabs(state);
  const groups: Group[] = [
    {
      title: "When Toasti opens",
      rows: [
        {
          id: "restore",
          name: "Continue where you left off",
          note: state.prefs.restore
            ? "Your tabs come back in their Spaces. Off: Toasti opens fresh next time."
            : "Toasti opens fresh next time, without the last session's tabs.",
          control: { kind: "switch", on: state.prefs.restore, action: setPrefs({ restore: !state.prefs.restore }) },
        },
      ],
    },
  ];
  if (context.features.has("sleep")) {
    groups.push({
      title: "Sleeping tabs",
      rows: [
        {
          id: "sleep",
          name: "Put the tabs you aren't using to sleep",
          note: `Frees their memory; a tab wakes when you show it. Toasti also does it after a tab has been unseen for hours. ${
            sleepy.length === 0 ? "None is awake now." : `${sleepy.length} ${sleepy.length === 1 ? "tab is" : "tabs are"} awake now.`
          }`,
          control: sleepy.length === 0 ? { kind: "none" } : { kind: "button", label: "Sleep now", action: { type: "sleepTabs", tabs: sleepy } },
        },
      ],
    });
  }
  return section("tabs", "Tabs", groups);
}

function search(state: BrowserState): Section {
  const picked = state.prefs.search;
  return section("search", "Search", [
    {
      title: "Engine",
      rows: [
        ...ENGINES.map(
          (engine): Row => ({
            id: `engine:${engine.id}`,
            name: engine.name,
            ...(engine.id === "duckduckgo" ? { note: "Type !ddg before a search to use DuckDuckGo once." } : {}),
            ...(engine.id === "kagi" ? { note: "Type !kagi for one search. Sign in at kagi.com." } : {}),
            control: { kind: "radio", on: picked === engine.id, action: { type: "setPrefs", prefs: { search: engine.id as EngineId } } },
          }),
        ),
        {
          id: "engine:note",
          name: picked === null ? "None picked yet" : "Used by the command bar",
          note:
            picked === null
              ? "Your first search asks which to use. Nobody paid to be in this list."
              : "Words you type in the command bar (❖L, ❖T) search with it. Nobody paid to be in this list.",
          control: { kind: "none" },
        },
      ],
    },
  ]);
}

function spaces(state: BrowserState, platform: Platform): Section {
  const yours = state.spaces.filter((space) => !space.agent);
  return section("spaces", "Spaces", [
    {
      title: "Your Spaces",
      rows: [
        ...yours.map(
          (space, index): Row => ({
            id: `space:${space.id}`,
            name: space.name,
            note: `${space.tabs.length} ${space.tabs.length === 1 ? "tab" : "tabs"}${index < 9 ? ` · ${spaceKeyLabel(platform, index + 1)}` : ""}`,
            control: { kind: "button", label: "Edit", action: { type: "editSpace", space: space.id } },
          }),
        ),
        {
          id: "space:new",
          name: "New Space",
          note: "A name, an icon and its colour",
          control: { kind: "button", label: "New…", action: { type: "newSpace" } },
        },
      ],
    },
    {
      title: "Cleaning up",
      rows: [
        {
          id: "cleanup",
          name: "New Spaces clean up tabs after",
          note: "Tabs left unseen that long go to Cleaned up (never pinned ones). Each Space can change it in its sheet.",
          control: { kind: "choice", options: CLEANUPS, value: state.prefs.cleanup, pick: (id) => ({ type: "setPrefs", prefs: { cleanup: id as CleanupAfter } }) },
        },
      ],
    },
  ]);
}

/** What a row a policy sets shows in its control's place. */
const MANAGED: Control = { kind: "text", text: "Managed" };

function downloads(folder: { path: string; managed: boolean }, context: SettingsContext): Section {
  const shown = context.home ? homeShort(folder.path, context.home) : folder.path;
  const chrome = context.chrome;
  const ask = context.features.has("downloadAsk") && chrome?.ask ? chrome.ask : null;
  const rows: Row[] = [
    {
      id: "downloadFolder",
      name: "Save files to",
      note: folder.managed
        ? `${shown}. Your organization sets this folder.`
        : ask?.on
          ? `${shown}, unless you pick another place for a file.`
          : `${shown}. Files save there without asking.`,
      control:
        folder.managed || !context.chooseDownloadFolder ? { kind: "none" } : { kind: "button", label: "Change…", action: context.chooseDownloadFolder },
    },
  ];
  if (ask && chrome) {
    rows.push({
      id: "downloadAsk",
      name: "Ask where to save each file",
      note: ask.managed ? "Your organization sets this." : "Each download asks for a folder and a name first.",
      control: ask.managed ? MANAGED : { kind: "switch", on: ask.on, action: () => chrome.setAskWhereToSave(!ask.on) },
    });
  }
  return section("downloads", "Downloads", [{ title: "Where files go", rows }]);
}

/** What a site keeps, in plain words: its cookies and size, then each permission of its own and its setting. */
export function siteNote(site: SiteEntry, withRules = true): string {
  const kept: string[] = [];
  if (site.cookies > 0) kept.push(`${site.cookies} ${site.cookies === 1 ? "cookie" : "cookies"}`);
  if (site.bytes > 0) kept.push(formatBytes(site.bytes));
  if (kept.length === 0 && site.entries > 0) kept.push("Some site data");
  const rules = new Map<string, string>();
  for (const rule of site.permissions) if (!rules.has(rule.kind)) rules.set(rule.kind, `${kindLook(rule.kind).label}: ${settingLabel(rule.setting)}`);
  const parts = [...kept, ...(withRules ? rules.values() : [])];
  return parts.length === 0 ? (withRules ? "Nothing stored" : "No data stored") : parts.join(" · ");
}

/** The most sites the list draws at once; a search finds the rest. */
export const SITES_SHOWN = 100;

/** The sites matching the words, the ones keeping the most first. */
export function shownSites(sites: readonly SiteEntry[], query: string): SiteEntry[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  return sortedSites(sites).filter((site) => words.every((word) => `${site.site} ${siteNote(site)}`.toLowerCase().includes(word)));
}

/** Where a site's rule applies, when it isn't simply the site over https: `[*.]noodle.example`, `http://…`. */
function patternNote(site: string, pattern: string): string | undefined {
  return pattern === `https://${site}:443` ? undefined : pattern.replace(/^\[\*\.\]/, "Every page of ");
}

/** A site's own permission, under it: the kind with its icon, and the site controls' chip. */
function permissionRow(site: SiteEntry, rule: SitePermissionRule, set: NonNullable<ChromeSettings["setSitePermission"]>): Row {
  const look = kindLook(rule.kind);
  const note = patternNote(site.site, rule.pattern);
  return {
    id: `site:${site.site}:${rule.kind}:${rule.pattern}`,
    name: look.label,
    ...(note ? { note } : {}),
    icon: look.icon,
    control:
      rule.options.length > 0
        ? { kind: "permission", setting: rule.setting, options: rule.options, set: (setting) => set(rule.pattern, rule.kind, setting) }
        : { kind: "text", text: settingLabel(rule.setting) },
  };
}

function sitesSection(chrome: ChromeSettings, context: SettingsContext): Section {
  const local = context.local ?? NO_LOCAL;
  const query = local.siteQuery.trim();
  const groups: Group[] = [];
  if (chrome.sites === null) {
    return section("sites", "Sites", [
      { title: "Sites with data or permissions", rows: [{ id: "sites:asking", name: "Asking Chrome…", control: { kind: "none" } }] },
    ]);
  }
  if (chrome.sites.length > 0 && context.setLocal) {
    const setLocal = context.setLocal;
    groups.push({
      title: "Find a site",
      bare: true,
      rows: [{ id: "sites:search", name: "Search sites", control: { kind: "search", value: local.siteQuery, hint: "Search sites", change: (text) => setLocal({ siteQuery: text }) } }],
    });
  }
  const found = shownSites(chrome.sites, query);
  const count = `${found.length} ${found.length === 1 ? "site" : "sites"}`;
  // Where Chrome can change a site's permission by its rule, each shows under its site with the
  // site controls' chip; elsewhere the site's line names them.
  const set = chrome.setSitePermission;
  const rows: Row[] = found.slice(0, SITES_SHOWN).flatMap((site) => [
    {
      id: `site:${site.site}`,
      name: site.site,
      note: siteNote(site, !set),
      control: { kind: "button", label: "Forget…", danger: true, confirm: "Yes, forget", action: () => chrome.forgetSite(site.site) },
    },
    ...(set ? site.permissions.map((rule) => permissionRow(site, rule, set)) : []),
  ]);
  if (found.length > SITES_SHOWN) {
    rows.push({ id: "sites:more", name: `${found.length - SITES_SHOWN} more`, note: "Search to find a site that isn't shown.", control: { kind: "none" } });
  }
  if (rows.length === 0) {
    rows.push(
      query === ""
        ? { id: "sites:none", name: "No site keeps data or permissions", note: "Sites you visit show here once they keep cookies or data.", control: { kind: "none" } }
        : { id: "sites:nothing", name: `No site matches “${query}”`, control: { kind: "none" } },
    );
  }
  groups.push({
    title: query === "" ? `Sites with data or permissions · ${count}` : `Matching · ${count}`,
    rows,
  });
  groups.push({
    title: "Forgetting a site",
    rows: [
      {
        id: "sites:forget",
        name: "What Forget does",
        note: "Deletes the site's cookies and data and sets what it may do back to the default. Signed-in sites sign you out. A site's own permissions change here, or from its site controls, by the address.",
        control: { kind: "none" },
      },
    ],
  });
  return section("sites", "Sites", groups);
}

const languageName = (state: LanguagesState, code: string): LanguageInfo =>
  state.available.find((language) => language.code === code) ?? { code, name: code, native: "", spellCheck: false };

/** The languages one could add that match the words (at most `max`), by name. */
export function addableLanguages(state: LanguagesState, query: string, max = 8): LanguageInfo[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  return state.available
    .filter((language) => !state.languages.includes(language.code))
    .filter((language) => words.every((word) => `${language.name} ${language.native} ${language.code}`.toLowerCase().includes(word)))
    .sort((a, b) => a.name.localeCompare(b.name))
    .slice(0, max);
}

function languagesSection(chrome: ChromeSettings, state: LanguagesState, context: SettingsContext): Section {
  const local = context.local ?? NO_LOCAL;
  const setLocal = context.setLocal;
  const mine = state.languages.filter((code) => !state.forced.includes(code));
  const order: Row[] = state.languages.map((code) => {
    const language = languageName(state, code);
    const forced = state.forced.includes(code);
    const at = mine.indexOf(code);
    const native = language.native && language.native !== language.name ? language.native : "";
    return {
      id: `language:${code}`,
      name: language.name,
      note: forced ? [native, "Your organization adds this one"].filter(Boolean).join(" · ") : native || undefined,
      control: forced
        ? MANAGED
        : {
            kind: "actions",
            items: [
              { icon: "arrow-up", label: `Move ${language.name} up`, press: () => chrome.setLanguages(moveLanguage(state, code, -1)), disabled: at <= 0 },
              { icon: "arrow-down", label: `Move ${language.name} down`, press: () => chrome.setLanguages(moveLanguage(state, code, 1)), disabled: at >= mine.length - 1 },
              { icon: "x", label: `Remove ${language.name}`, press: () => chrome.setLanguages(removeLanguage(state, code)), disabled: mine.length <= 1 },
            ],
          },
    };
  });
  const adding = local.adding;
  if (setLocal) {
    order.push({
      id: "language:add",
      name: "Add a language",
      note: adding === null ? undefined : "Pick one from the list below, or close the list.",
      control:
        adding === null
          ? { kind: "button", label: "Add…", action: () => setLocal({ adding: "" }) }
          : { kind: "button", label: "Done", action: () => setLocal({ adding: null }) },
    });
  }
  const groups: Group[] = [{ title: "Pages are asked for these, in order", rows: order }];
  if (adding !== null && setLocal) {
    groups.push({
      title: "Add a language",
      bare: true,
      rows: [{ id: "language:find", name: "Find a language", control: { kind: "search", value: adding, hint: "Find a language", change: (text) => setLocal({ adding: text }) } }],
    });
    const found = addableLanguages(state, adding);
    groups.push({
      title: adding.trim() === "" ? "Languages" : "Matching",
      rows:
        found.length === 0
          ? [{ id: "language:nothing", name: `No language matches “${adding.trim()}”`, control: { kind: "none" } }]
          : found.map((language) => ({
              id: `language:add:${language.code}`,
              name: language.name,
              note: language.native && language.native !== language.name ? language.native : undefined,
              control: { kind: "button", label: "Add", action: () => chrome.setLanguages(addLanguage(state, language.code)) },
            })),
    });
  }
  const checkable = spellCheckable(state);
  const spell: Row[] = [
    {
      id: "spellCheck",
      name: "Check spelling as you type",
      note: state.spellCheckManaged ? "Your organization sets this." : "Words a dictionary doesn't know get a red line in text fields.",
      control: state.spellCheckManaged ? MANAGED : { kind: "switch", on: state.spellCheck, action: () => chrome.setSpellCheck(!state.spellCheck) },
    },
  ];
  if (state.spellCheck) {
    if (checkable.length === 0) {
      spell.push({ id: "spellCheck:none", name: "No dictionary for these languages", note: "Add a language spell check knows to use it.", control: { kind: "none" } });
    }
    for (const language of checkable) {
      const on = state.spellCheckLanguages.includes(language.code);
      const next = on ? state.spellCheckLanguages.filter((code) => code !== language.code) : [...state.spellCheckLanguages, language.code];
      spell.push({
        id: `spellCheck:${language.code}`,
        name: language.name,
        note: "Its dictionary",
        control: state.spellCheckManaged ? MANAGED : { kind: "switch", on, action: () => chrome.setSpellCheck(true, next) },
      });
    }
  }
  groups.push({ title: "Spell check", rows: spell });
  return section("languages", "Languages", groups);
}

const RANGES: { id: ClearSince; label: string }[] = [
  { id: "hour", label: "Last hour" },
  { id: "day", label: "Last day" },
  { id: "week", label: "Last week" },
  { id: "all", label: "All time" },
];

function privacy(clear: (what: ClearWhat[], since: ClearSince) => void): Section {
  return section("privacy", "Privacy", [
    {
      title: "Clear browsing data",
      rows: RANGES.map((range) => ({
        id: `clear:${range.id}`,
        name: range.label,
        note: "History, cookies and cache from then on. Signed-in sites sign you out.",
        control: {
          kind: "button",
          label: "Clear…",
          danger: true,
          confirm: "Yes, clear",
          action: () => clear(["history", "cookies", "cache"], range.id),
        },
      })),
    },
  ]);
}

function agents(grants: AgentGrant[]): Section {
  return section("agents", "Agents", [
    {
      title: "Allowed agents",
      rows:
        grants.length === 0
          ? [
              {
                id: "agents:none",
                name: "No agent is allowed yet",
                note: "An agent asks the first time it connects (toasti mcp). Its tabs open in its own Space.",
                control: { kind: "none" },
              },
            ]
          : grants.map((grant) => ({
              id: `agent:${grant.key}`,
              name: grant.name,
              note: `${grant.scopes.join(", ") || "No scopes"}${grant.program ? ` · ${grant.program}` : ""}`,
              control: { kind: "button", label: "Revoke", danger: true, action: grant.revoke },
            })),
    },
  ]);
}

/** Every key the shell takes, as this platform writes it (`keyAction` in `shell/Shell.tsx`). */
export function shortcutRows(platform: Platform): { title: string; keys: { name: string; keys: string; note?: string }[] }[] {
  const dashi = platform === "dashi";
  const key = (k: string) => shortcutLabel(platform, k);
  const ctrl = platform === "mac" || platform === "dashi" ? "⌃" : "Ctrl+";
  // Where Ctrl is the shortcut key, a page keeps save and redo (`shell/pass-keys.ts`, `PAGE_KEEPS`).
  const ctrlKeys = platform === "linux" || platform === "windows";
  return [
    {
      title: "Tabs",
      keys: [
        { name: "Address and search", keys: key("L") },
        { name: "New tab", keys: key("T") },
        { name: "Close the tab", keys: key("W") },
        { name: "Open the tab closed last", keys: shortcutLabel(platform, platform === "linux" || platform === "windows" ? "Shift+T" : "⇧T") },
        { name: "Go to a tab of this Space", keys: `${key("1")}–8, ${key("9")} the last` },
        { name: "Bookmark the page", keys: key("D") },
        { name: "Next tab, previous tab", keys: `${ctrl}Tab, ${ctrl}${platform === "linux" || platform === "windows" ? "Shift+" : "⇧"}Tab` },
      ],
    },
    {
      title: "Spaces",
      keys: [
        {
          name: "Switch Space",
          keys: `${spaceKeyLabel(platform, 1)}–9`,
          note: dashi ? "On Dashi these are the desktops': use the track, or swipe sideways on the sidebar" : "Or swipe sideways on the sidebar",
        },
        { name: "New Space", keys: ctrlShiftLabel(platform, "N") },
        { name: "Move the tab to a Space", keys: ctrlShiftLabel(platform, "M") },
      ],
    },
    {
      title: "Window",
      keys: [
        { name: "Show or hide the sidebar", keys: key("S"), ...(ctrlKeys ? { note: "A page with the keyboard keeps Ctrl+S (save)" } : {}) },
        ...(hasPageTools(platform)
          ? [
              { name: "Find in the page", keys: key("F") },
              { name: "Next match, previous match", keys: `${key("G")}, ${shortcutLabel(platform, platform === "linux" || platform === "windows" ? "Shift+G" : "⇧G")}` },
            ]
          : [{ name: "Developer tools", keys: "⌥⌘I" }]),
        { name: "History", keys: key("Y"), ...(ctrlKeys ? { note: "A page with the keyboard keeps Ctrl+Y (redo)" } : {}) },
        { name: "Library (bookmarks)", keys: shiftShortcutLabel(platform, "O") },
        { name: "Downloads", keys: key("J") },
        { name: "Settings", keys: key(","), ...(dashi ? { note: "On Dashi this opens Dashi's Settings: use the command bar" } : {}) },
      ],
    },
  ];
}

function shortcuts(platform: Platform): Section {
  return section(
    "shortcuts",
    "Shortcuts",
    shortcutRows(platform).map((group) => ({
      title: group.title,
      rows: group.keys.map((entry) => ({ id: `key:${entry.name}`, name: entry.name, note: entry.note, control: { kind: "text", text: entry.keys } })),
    })),
  );
}

function importing(state: BrowserState): Section {
  const rows: Row[] = [
    {
      id: "import",
      name: "Import from another browser",
      note: "Spaces, pinned tabs and Favorites from Arc, Chrome, Firefox, Zen and others",
      control: { kind: "button", label: "Import…", action: { type: "openImport" } },
    },
  ];
  if (state.lastImport) {
    rows.push({
      id: "undoImport",
      name: `Undo the import from ${state.lastImport.from}`,
      note: "Takes away what it added",
      control: { kind: "button", label: "Undo", action: { type: "undoImport" } },
    });
  }
  return section("import", "Import", [{ title: "Bring your things along", rows }]);
}

/** Where ❖D puts new bookmarks, and the Library; only once Chrome has sent its bookmarks. */
function bookmarks(state: BrowserState, tree: BookmarkTree): Section {
  const into = newBookmarkFolder(state) ?? tree.other.id;
  const folders = folderList(tree);
  const name = folders.find((folder) => folder.id === into)?.title ?? tree.other.title;
  return section("bookmarks", "Bookmarks", [
    {
      title: "Bookmarks",
      rows: [
        {
          id: "bookmarkFolder",
          name: "New bookmarks go to",
          note: `${name}. The Bookmarked card can move each one elsewhere.`,
          control: {
            kind: "chips",
            options: folders.map((folder) => ({ id: folder.id, label: folder.title })),
            value: into,
            pick: (id) => setPrefs({ bookmarkFolder: id === tree.other.id ? null : id }),
          },
        },
        {
          id: "libraryPage",
          name: "Library",
          note: `${totalBookmarks(tree)} bookmarks, by folder`,
          control: { kind: "button", label: "Open", action: { type: "openPage", page: "library" } },
        },
      ],
    },
  ]);
}

/** Developer mode and the Extensions page; only once Chrome has sent its extensions. */
function extensions(now: ExtensionsState): Section {
  const count = now.extensions.length;
  return section("extensions", "Extensions", [
    {
      title: "Extensions",
      rows: [
        {
          id: "extensionsPage",
          name: "Extensions",
          note: count === 0 ? "None yet" : `${count} ${count === 1 ? "extension" : "extensions"}, ${now.extensions.filter((each) => each.enabled).length} on`,
          control: { kind: "button", label: "Open", action: { type: "openPage", page: "extensions" } },
        },
        {
          id: "developerMode",
          name: "Developer mode",
          note: "Load an unpacked extension from a folder, on the Extensions page",
          control: { kind: "switch", on: now.developerMode, action: { type: "developerMode", on: !now.developerMode } },
        },
      ],
    },
  ]);
}

function system(state: BrowserState, context: SettingsContext): Section {
  const rows: Row[] = [];
  if (context.settingsFile) {
    const shown = context.home ? homeShort(context.settingsFile, context.home) : context.settingsFile;
    rows.push({ id: "settingsFile", name: "Settings file", note: shown, control: { kind: "none" } });
  }
  const reset: Action[] = [
    setPrefs({ ...DEFAULT_PREFS, search: state.prefs.search }),
    { type: "setTheme", theme: "system" },
    { type: "resetGlass" },
    ...(state.sidebar === "pinned" ? [] : [{ type: "toggleSidebar" } as Action]),
  ];
  rows.push({
    id: "reset",
    name: "Reset settings",
    note: "The look, the sidebar and how tabs start go back to how Toasti came. Your search engine, Spaces and agents stay.",
    control: { kind: "button", label: "Reset…", danger: true, confirm: "Yes, reset", action: reset },
  });
  return section("system", "System", [{ title: "Toasti", rows }]);
}

function about(context: SettingsContext): Section {
  return section("about", "About", [
    {
      title: "Toasti",
      rows: [
        { id: "version", name: "Version", note: "Alpha, run from the repository", control: { kind: "text", text: VERSION } },
        { id: "chromium", name: "Chromium", note: "The engine pages run in", control: { kind: "text", text: context.chromium } },
        { id: "aboutPage", name: "About Toasti", note: "Its own page, with Tostada", control: { kind: "button", label: "Open", action: { type: "openPage", page: "about" } } },
      ],
    },
    {
      title: "Licences",
      rows: LICENCES.map((item) => ({ id: `licence:${item.name}`, name: item.name, note: item.licence, control: { kind: "none" } })),
    },
  ]);
}

/** Every section Settings shows: those the alpha can back, and the ones Chrome or agents make possible. */
export function settingsSections(state: BrowserState, context: SettingsContext): Section[] {
  const sections = [appearance(state, context), tabs(state, context), search(state), spaces(state, context.platform)];
  if (context.features.has("clearData") && context.clearData) sections.push(privacy(context.clearData));
  const chrome = context.chrome;
  if (chrome && context.features.has("sites")) sections.push(sitesSection(chrome, context));
  sections.push(shortcuts(context.platform));
  if (context.features.has("downloadFolder") && context.downloadFolder) sections.push(downloads(context.downloadFolder, context));
  if (chrome?.languages && context.features.has("languages")) sections.push(languagesSection(chrome, chrome.languages, context));
  sections.push(importing(state));
  if (state.bookmarks) sections.push(bookmarks(state, state.bookmarks));
  if (state.extensions) sections.push(extensions(state.extensions));
  if (context.agents !== null) sections.push(agents(context.agents));
  sections.push(system(state, context), about(context));
  return sections;
}

/** The groups whose rows match a search, across every section, each titled with its section. */
export function searchSettings(sections: Section[], query: string): Group[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (words.length === 0) return [];
  const found: Group[] = [];
  for (const section of sections) {
    for (const group of section.groups) {
      const rows = group.rows.filter((row) => {
        if (row.control.kind === "search") return false;
        const text = `${section.name} ${group.title} ${row.name} ${row.note ?? ""}`.toLowerCase();
        return words.every((word) => text.includes(word));
      });
      if (rows.length > 0) found.push({ title: `${section.name} · ${group.title}`, rows });
    }
  }
  return found;
}
