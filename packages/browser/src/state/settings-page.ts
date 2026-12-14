/**
 * Settings (`toasti:settings`, ❖,; the experience canvas's Settings board):
 * the sections the alpha backs with real behaviour, as rows of controls,
 * searched across all of them. Sections that can't work yet are left out,
 * never shown dead. The view (`shell/SettingsPage.tsx`) draws these.
 */
import { type Platform, ctrlShiftLabel, spaceKeyLabel } from "../platform.ts";
import type { ClearSince, ClearWhat } from "../bridge/protocol.ts";
import type { IconName } from "../shell/icons.tsx";
import { VERSION } from "../version.ts";
import { homeShort } from "./folders.ts";
import { ENGINES, type EngineId } from "./search.ts";
import type { Action, BrowserState, CleanupAfter, ContrastSetting, SidebarSide, ThemeSetting } from "./types.ts";

export type SectionId = "appearance" | "search" | "spaces" | "startup" | "downloads" | "privacy" | "agents" | "about";

export type Control =
  | { kind: "switch"; on: boolean; action: Action | (() => void) }
  | { kind: "choice"; options: { id: string; label: string }[]; value: string | null; pick: (id: string) => Action }
  | { kind: "radio"; on: boolean; action: Action }
  /** `confirm`: the label its first press turns it into; the second press does it. */
  | { kind: "button"; label: string; action: Action | (() => void); danger?: boolean; confirm?: string }
  | { kind: "text"; text: string }
  | { kind: "none" };

export interface Row {
  id: string;
  name: string;
  note?: string;
  control: Control;
}

export interface Group {
  title: string;
  rows: Row[];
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
  /** The home folder, shown as `~`. */
  home?: string;
}

const SIDES: { id: SidebarSide; label: string }[] = [
  { id: "left", label: "Left" },
  { id: "right", label: "Right" },
];

const CONTRASTS: { id: ContrastSetting; label: string }[] = [
  { id: "system", label: "System" },
  { id: "high", label: "On" },
  { id: "standard", label: "Off" },
];

const THEMES: { id: ThemeSetting; label: string }[] = [
  { id: "system", label: "System" },
  { id: "light", label: "Light" },
  { id: "dark", label: "Dark" },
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
  search: "magnifying-glass",
  spaces: "squares-four",
  startup: "arrow-clockwise",
  downloads: "download-simple",
  privacy: "shield-check",
  agents: "robot",
  about: "info",
};

const section = (id: SectionId, name: string, groups: Group[]): Section => ({ id, name, icon: ICONS[id], groups });

/** What the high contrast row says System is following. */
function contrastNote(desktop: boolean | null | undefined): string {
  const said = desktop === true ? "on" : desktop === false ? "off" : "not told";
  return `In Dark: a Sky active row with black words, and white lines. System follows the desktop (${said}).`;
}

function appearance(state: BrowserState, context: SettingsContext): Section {
  return section("appearance", "Appearance", [
    {
      title: "Window",
      rows: [
        {
          id: "theme",
          name: "Theme",
          note: "System follows the desktop. Sites that support it are told Dark too.",
          control: { kind: "choice", options: THEMES, value: state.theme, pick: (id) => ({ type: "setTheme", theme: id as ThemeSetting }) },
        },
        {
          id: "contrast",
          name: "High contrast",
          note: contrastNote(context.desktopContrast),
          control: {
            kind: "choice",
            options: CONTRASTS,
            value: state.prefs.contrast,
            pick: (id) => ({ type: "setPrefs", prefs: { contrast: id as ContrastSetting } }),
          },
        },
        {
          id: "classic",
          name: "Classic",
          note: "Tostada off everywhere: the new tab page, first run and About.",
          control: { kind: "switch", on: state.prefs.classic, action: { type: "setPrefs", prefs: { classic: !state.prefs.classic } } },
        },
        {
          id: "sidebarSide",
          name: "Sidebar",
          note: "The side of the window it sits on, pinned or floating out. The window's controls go with it.",
          control: {
            kind: "choice",
            options: SIDES,
            value: state.prefs.sidebarSide,
            pick: (id) => ({ type: "setPrefs", prefs: { sidebarSide: id as SidebarSide } }),
          },
        },
        {
          id: "glass",
          name: "Sidebar glass",
          note: `${state.glass.on ? "Frosted" : "Solid"}. "Sidebar colour and glass…" in the Space's menu opens the same panel.`,
          control: { kind: "button", label: "Customize…", action: { type: "customize", open: true } },
        },
      ],
    },
  ]);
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
          note: "A name, a colour, a tile",
          control: { kind: "button", label: "New…", action: { type: "newSpace" } },
        },
        {
          id: "space:import",
          name: "Import from another browser",
          note: "Spaces, pinned tabs and Favorites from Arc, Chrome, Firefox, Zen and others",
          control: { kind: "button", label: "Import…", action: { type: "openImport" } },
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
    {
      title: "Keys",
      rows: [
        { id: "key:switch", name: "Switch Space", note: "Or swipe sideways with two fingers on the sidebar", control: { kind: "text", text: `${spaceKeyLabel(platform, 1)}–9` } },
        { id: "key:new", name: "New Space", note: "With the selected tabs, if any", control: { kind: "text", text: ctrlShiftLabel(platform, "N") } },
        { id: "key:move", name: "Move tab to a Space", note: "The shown tab, or the selection", control: { kind: "text", text: ctrlShiftLabel(platform, "M") } },
      ],
    },
  ]);
}

function startup(state: BrowserState): Section {
  return section("startup", "Startup", [
    {
      title: "When Toasti opens",
      rows: [
        {
          id: "restore",
          name: "Continue where you left off",
          note: state.prefs.restore
            ? "Your tabs come back in their Spaces. Off: Toasti opens fresh next time."
            : "Toasti opens fresh next time, without the last session's tabs.",
          control: { kind: "switch", on: state.prefs.restore, action: { type: "setPrefs", prefs: { restore: !state.prefs.restore } } },
        },
      ],
    },
  ]);
}

function downloads(folder: { path: string; managed: boolean }, context: SettingsContext): Section {
  const shown = context.home ? homeShort(folder.path, context.home) : folder.path;
  return section("downloads", "Downloads", [
    {
      title: "Where files go",
      rows: [
        {
          id: "downloadFolder",
          name: "Save files to",
          note: folder.managed ? `${shown}. Your organization sets this folder.` : `${shown}. Files save there without asking.`,
          control:
            folder.managed || !context.chooseDownloadFolder
              ? { kind: "none" }
              : { kind: "button", label: "Change…", action: context.chooseDownloadFolder },
        },
      ],
    },
  ]);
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

function about(context: SettingsContext): Section {
  return section("about", "About", [
    {
      title: "Toasti",
      rows: [
        { id: "version", name: "Version", note: "Alpha, run from the repository", control: { kind: "text", text: VERSION } },
        { id: "chromium", name: "Chromium", note: "The engine pages run in", control: { kind: "text", text: context.chromium } },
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
  const sections = [appearance(state, context), search(state), spaces(state, context.platform), startup(state)];
  if (context.features.has("downloadFolder") && context.downloadFolder) sections.push(downloads(context.downloadFolder, context));
  if (context.features.has("clearData") && context.clearData) sections.push(privacy(context.clearData));
  if (context.agents !== null) sections.push(agents(context.agents));
  sections.push(about(context));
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
        const text = `${section.name} ${group.title} ${row.name} ${row.note ?? ""}`.toLowerCase();
        return words.every((word) => text.includes(word));
      });
      if (rows.length > 0) found.push({ title: `${section.name} · ${group.title}`, rows });
    }
  }
  return found;
}
