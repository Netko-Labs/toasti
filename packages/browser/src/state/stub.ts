/**
 * The prototype's data: the plan's mockups (docs/plan.html), until the
 * bridge to Chrome's browser layer gives real tabs (decision 2).
 */
import { DEFAULT_GLASS, type GlassSettings } from "../glass.ts";
import type { BrowserState, Pin, SidebarMode, Space, Tab, ThemeSetting } from "./types.ts";

const tab = (id: string, title: string, url: string, mark: string): Tab => ({ id, title, url, favicon: `mark:${mark}` });

/** The experience canvas's invented sites (`Win`, `Favicon`): their marks are the stub's favicons. */
const SPACES: Space[] = [
  {
    id: "home",
    name: "Home",
    color: "kombu",
    active: "stock",
    tabs: [
      tab("stock", "A clear stock, start to finish", "https://brothnotes.org/stock", "broth"),
      tab("kombu", "Kombu: what to buy", "https://kombu.shop/guide", "kombu"),
      tab("ume", "Ume plum season", "https://umediary.jp/season", "ume"),
      tab("miso", "Miso, light and dark", "https://misoworks.example/light-and-dark", "miso"),
      tab("knife", "Knife sharpening basics", "https://whetstone.example/basics", "knife"),
    ],
  },
  {
    id: "work",
    name: "Work",
    color: "mizu",
    active: "release",
    tabs: [
      tab("release", "Release notes draft", "https://kettle.example/release-notes", "kettle"),
      tab("prices", "Price per gram, 6 shops", "https://pantry.example/prices", "pantry"),
      tab("intranet", "Team directory", "https://intranet.example/people", "intranet"),
      tab("blank", "localhost:5173 · cart", "http://localhost:5173/cart", "globe"),
    ],
  },
  {
    id: "weekend",
    name: "Weekend",
    color: "kabocha",
    active: "ramen",
    tabs: [tab("ramen", "Noodle bars near the market", "https://noodlemap.example/market", "noodle")],
  },
];

const PINS: Pin[] = [
  { id: "broth", title: "Broth Notes", url: "https://brothnotes.org", favicon: "mark:broth" },
  { id: "tide", title: "Tide tables", url: "https://tides.example", favicon: "mark:tide" },
  { id: "ume", title: "Ume diary", url: "https://umediary.jp", favicon: "mark:ume" },
  { id: "timer", title: "Kitchen timer", url: "https://timer.example", favicon: "mark:timer" },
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
    space: "home",
    pins: PINS,
    command: null,
    find: null,
    sidebarHovered: false,
    nextId: 1,
    engine,
    sidebar,
    theme,
    glass,
    customize: false,
  };
}
