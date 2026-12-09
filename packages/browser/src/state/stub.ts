/**
 * The prototype's data: the plan's mockups (docs/plan.html), until the
 * bridge to Chrome's browser layer gives real tabs (decision 2).
 */
import { DEFAULT_GLASS, type GlassSettings } from "../glass.ts";
import type { BrowserState, Pin, SidebarMode, Space, Tab, ThemeSetting } from "./types.ts";

const tab = (id: string, title: string, url: string, color: string, letter: string): Tab => ({
  id,
  title,
  url,
  color,
  letter,
});

const SPACES: Space[] = [
  {
    id: "work",
    name: "Work",
    color: "accent",
    active: "trails",
    tabs: [
      tab("trails", "Sierra Loop · Trails", "https://trails.example/sierra-loop", "#3F8F5A", "T"),
      tab("docs", "Metal · external surfaces", "https://docs.example/metal/surfaces", "#0087C7", "m"),
      tab("shop", "Checkout · Field & Pack", "https://fieldandpack.example/checkout", "#C66F22", "F"),
      tab("notes", "Fedora 44 release notes", "https://docs.fedoraproject.org/f44", "#3D7AB0", "f"),
      tab("copr", "COPR · pejedev/dashi", "https://copr.fedorainfracloud.org/pejedev/dashi", "#6F8A2A", "C"),
    ],
  },
  {
    id: "dashi",
    name: "Dashi",
    color: "web",
    active: "checklist",
    tabs: [
      tab("checklist", "Release checklist", "https://docs.example/dashi/release", "#3D7AB0", "R"),
      tab("surfaces", "Metal · surfaces", "https://docs.example/metal/surfaces", "#0087C7", "m"),
    ],
  },
  {
    id: "home",
    name: "Home",
    color: "ume",
    active: "recipes",
    tabs: [tab("recipes", "Dashi stock · Recipes", "https://recipes.example/dashi-stock", "#D0596F", "R")],
  },
];

const PINS: Pin[] = [
  { id: "wiki", title: "Wiki", url: "https://wiki.example", color: "#4A9A7E", letter: "W" },
  { id: "mail", title: "Mail", url: "https://mail.example", color: "#D0596F", letter: "@" },
  { id: "calendar", title: "Calendar", url: "https://calendar.example", color: "#C66F22", letter: "31" },
  { id: "music", title: "Music", url: "https://music.example", color: "#2B8597", letter: "♪" },
];

/** The prototype's Spaces and tabs, or (with Chrome as the engine) the Spaces alone: Chrome reports the tabs. */
export function stubState(
  engine = false,
  theme: ThemeSetting = "system",
  glass: GlassSettings = DEFAULT_GLASS,
  sidebar: SidebarMode = "pinned",
): BrowserState {
  return {
    spaces: SPACES.map((space) =>
      engine ? { ...space, tabs: [], active: null } : { ...space, tabs: space.tabs.map((t) => ({ ...t })) },
    ),
    space: "work",
    pins: PINS,
    command: null,
    editingAddress: false,
    nextId: 1,
    engine,
    sidebar,
    theme,
    glass,
    customize: false,
  };
}
