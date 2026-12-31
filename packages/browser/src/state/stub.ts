/**
 * The prototype's data: the plan's mockups (docs/plan.html), until the
 * bridge to Chrome's browser layer gives real tabs (decision 2).
 */
import { adoptFavorites } from "./favorites.ts";
import { stubReadingList } from "./reading-list.ts";
import { stubBookmarks, stubExtensions } from "./stub-bookmarks.ts";
import type { TabMedia } from "../bridge/protocol.ts";
import { DEFAULT_GLASS, type GlassSettings } from "../glass.ts";
import { BLUEBERRY } from "../palette.ts";
import { normalize } from "./spaces.ts";
import { type BrowserState, DEFAULT_PREFS, type Pin, type SidebarMode, type Space, type Tab, type ThemeSetting } from "./types.ts";

const tab = (id: string, title: string, url: string, mark: string): Tab => ({ id, title, url, favicon: `mark:${mark}` });

/** The experience canvas's invented sites (`Win`, `Favicon`): their marks are the stub's favicons. */
const SPACES: Space[] = [
  {
    id: "home",
    name: "Home",
    color: "basil",
    icon: "house",
    cleanup: "off",
    folders: [],
    active: "stock",
    tabs: [
      tab("stock", "A clear stock, start to finish", "https://brothnotes.org/stock", "broth"),
      tab("kombu", "Kombu: what to buy", "https://kombu.shop/guide", "kombu"),
      { ...tab("ume", "Ume plum season", "https://umediary.jp/season", "ume"), audible: true },
      // Asleep, as the canvas shows one (Chrome let its page go).
      { ...tab("miso", "Miso, light and dark", "https://misoworks.example/light-and-dark", "miso"), sleep: "discarded" },
      tab("knife", "Knife sharpening basics", "https://whetstone.example/basics", "knife"),
    ],
  },
  {
    id: "work",
    name: "Work",
    color: "sky",
    icon: "briefcase",
    cleanup: "1w",
    folders: [{ id: "f-reading", name: "Reading", open: true }],
    active: "release",
    tabs: [
      tab("release", "Release notes draft", "https://kettle.example/release-notes", "kettle"),
      tab("prices", "Price per gram, 6 shops", "https://pantry.example/prices", "pantry"),
      { ...tab("intranet", "Team directory", "https://intranet.example/people", "intranet"), pinned: true, home: "https://intranet.example/people" },
      { ...tab("wiki", "Stock rotation runbook", "https://wiki.example/runbook", "wiki"), folder: "f-reading" },
      tab("blank", "localhost:5173 · cart", "http://localhost:5173/cart", "globe"),
    ],
  },
  {
    id: "weekend",
    name: "Weekend",
    color: "marmalade",
    icon: "cooking-pot",
    cleanup: "off",
    folders: [],
    active: "ramen",
    tabs: [tab("ramen", "Noodle bars near the market", "https://noodlemap.example/market", "noodle")],
  },
  {
    id: "agent-claude",
    name: "Claude Code",
    color: BLUEBERRY.light,
    icon: "robot",
    cleanup: "off",
    folders: [],
    active: "checkout",
    agent: true,
    tabs: [tab("checkout", "Checkout test: kombu-shop", "https://kombu.shop/checkout", "kombu")],
  },
];

const PINS: Pin[] = [
  { id: "broth", title: "Broth Notes", url: "https://brothnotes.org", favicon: "mark:broth" },
  { id: "tide", title: "Tide tables", url: "https://tides.example", favicon: "mark:tide" },
  { id: "ume", title: "Ume diary", url: "https://umediary.jp", favicon: "mark:ume" },
  { id: "timer", title: "Kitchen timer", url: "https://timer.example", favicon: "mark:timer" },
];

/**
 * What the stub's playing tabs say, as Chrome's media sessions would (the now-playing widget): a
 * radio plays, and a video waits paused until `STUB_VIDEO_STARTS_MS` after the shell starts, so
 * the pill shows over a hidden sidebar.
 */
export const STUB_VIDEO_STARTS_MS = 10_000;

export function stubMedia(): Map<string, TabMedia> {
  const media = (extra: Partial<TabMedia>): TabMedia => ({
    type: "media",
    tab: 0,
    state: "playing",
    title: "",
    artist: "",
    album: "",
    artwork: "",
    actions: ["play", "pause"],
    video: false,
    pip: false,
    ...extra,
  });
  return new Map([
    ["ume", media({ title: "Ume season, a slow radio", artist: "Nights on the coast", actions: ["play", "pause", "previousTrack", "nextTrack"] })],
    ["knife", media({ state: "paused", video: true, actions: ["play", "pause", "seekBackward", "seekForward", "enterPictureInPicture"] })],
  ]);
}

/** The prototype's Spaces and tabs, or (with Chrome as the engine) the Spaces alone: Chrome reports the tabs. */
export function stubState(
  engine = false,
  theme: ThemeSetting = "system",
  glass: GlassSettings = DEFAULT_GLASS,
  sidebar: SidebarMode = "pinned",
): BrowserState {
  return {
    // With Chrome, no agents' Spaces yet (their wiring comes after the alpha).
    spaces: SPACES.filter((space) => !(engine && space.agent)).map((space) =>
      engine ? { ...space, tabs: [], folders: [], active: null } : adoptFavorites(normalize({ ...space, tabs: space.tabs.map((t) => ({ ...t })) }), PINS),
    ),
    space: "home",
    // Favorites are yours to add with Chrome; the stub shows the canvas's.
    pins: engine ? [] : PINS,
    command: null,
    find: null,
    sidebarHovered: false,
    nextId: 1,
    engine,
    sidebar,
    theme,
    glass,
    customize: false,
    cleaned: [],
    selected: [],
    overlay: null,
    extensionPopup: null,
    drag: null,
    prefs: DEFAULT_PREFS,
    askEngine: null,
    welcome: false,
    // Chrome's bookmarks and extensions come from Chrome; the stub has its own (`stub-bookmarks.ts`).
    ...(engine ? {} : { bookmarks: stubBookmarks(Date.now()), extensions: stubExtensions(), readingList: stubReadingList(Date.now()) }),
  };
}
