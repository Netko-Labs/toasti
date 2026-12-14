/**
 * Which browsers, and which of their profiles, are on this computer: only
 * folder names and whether a file is there, nothing inside a file is read
 * until the person picks one (`profile.ts`).
 *
 * Arc never ran on Linux: there, its files arrive as a folder copied from a
 * Mac or a PC, picked in Toasti's folder chooser (`arcFolder`). On macOS and
 * Windows Arc is found where it keeps them; those paths are written now and
 * used once Toasti runs there.
 */
import { existsSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import type { BrowserKind } from "./types.ts";

export interface FoundProfile {
  browser: BrowserKind;
  /** The profile's folder name, as a person can tell them apart ("Default", "Profile 1", "default-release"). */
  label: string;
  /** The profile's folder (Chromium's `Default`, Firefox's `xxxx.default-release`), or Safari's. */
  dir: string;
  /** Arc's `StorableSidebar.json`. */
  sidebar?: string;
}

export interface FoundBrowser {
  browser: BrowserKind;
  profiles: FoundProfile[];
}

export interface Where {
  home: string;
  platform: NodeJS.Platform;
  env: Record<string, string | undefined>;
}

export function here(): Where {
  return { home: process.env.HOME ?? "", platform: process.platform, env: process.env };
}

const CHROMIUM_FAMILY: BrowserKind[] = ["chrome", "chromium", "brave", "vivaldi", "edge", "helium"];
const FIREFOX_FAMILY: BrowserKind[] = ["firefox", "zen"];

/** Where each Chromium browser keeps its profiles (its `User Data`). */
export function chromiumRoots(browser: BrowserKind, where: Where): string[] {
  const { home, platform, env } = where;
  if (platform === "darwin") {
    const support = join(home, "Library", "Application Support");
    const mac: Partial<Record<BrowserKind, string>> = {
      chrome: "Google/Chrome",
      chromium: "Chromium",
      brave: "BraveSoftware/Brave-Browser",
      vivaldi: "Vivaldi",
      edge: "Microsoft Edge",
      helium: "net.imput.helium",
      arc: "Arc/User Data",
    };
    return mac[browser] ? [join(support, mac[browser] as string)] : [];
  }
  if (platform === "win32") {
    const local = env.LOCALAPPDATA ?? join(home, "AppData", "Local");
    const win: Partial<Record<BrowserKind, string>> = {
      chrome: "Google\\Chrome\\User Data",
      chromium: "Chromium\\User Data",
      brave: "BraveSoftware\\Brave-Browser\\User Data",
      vivaldi: "Vivaldi\\User Data",
      edge: "Microsoft\\Edge\\User Data",
      helium: "imput\\Helium\\User Data",
    };
    if (browser === "arc") return arcWindowsFolders(local).map((dir) => join(dir, "User Data"));
    return win[browser] ? [join(local, win[browser] as string)] : [];
  }
  const config = env.XDG_CONFIG_HOME?.startsWith("/") ? env.XDG_CONFIG_HOME : join(home, ".config");
  const linux: Partial<Record<BrowserKind, { dir: string; flatpak?: string; snap?: string }>> = {
    chrome: { dir: "google-chrome", flatpak: "com.google.Chrome/config/google-chrome" },
    chromium: { dir: "chromium", flatpak: "org.chromium.Chromium/config/chromium", snap: "chromium/common/chromium" },
    brave: { dir: "BraveSoftware/Brave-Browser", flatpak: "com.brave.Browser/config/BraveSoftware/Brave-Browser" },
    vivaldi: { dir: "vivaldi", flatpak: "com.vivaldi.Vivaldi/config/vivaldi" },
    edge: { dir: "microsoft-edge", flatpak: "com.microsoft.Edge/config/microsoft-edge" },
    helium: { dir: "net.imput.helium" },
  };
  const at = linux[browser];
  if (!at) return [];
  return [
    join(config, at.dir),
    ...(at.flatpak ? [join(home, ".var", "app", at.flatpak)] : []),
    ...(at.snap ? [join(home, "snap", at.snap)] : []),
  ];
}

/** Where Firefox and Zen keep their profiles. */
export function firefoxRoots(browser: BrowserKind, where: Where): string[] {
  const { home, platform, env } = where;
  if (platform === "darwin") {
    const support = join(home, "Library", "Application Support");
    return [join(support, browser === "zen" ? "zen" : "Firefox", "Profiles")];
  }
  if (platform === "win32") {
    const roaming = env.APPDATA ?? join(home, "AppData", "Roaming");
    return [join(roaming, browser === "zen" ? "zen" : "Mozilla\\Firefox", "Profiles")];
  }
  const config = env.XDG_CONFIG_HOME?.startsWith("/") ? env.XDG_CONFIG_HOME : join(home, ".config");
  if (browser === "zen") return [join(home, ".zen"), join(config, "zen"), join(home, ".var", "app", "app.zen_browser.zen", ".zen")];
  return [
    join(home, ".mozilla", "firefox"),
    join(config, "mozilla", "firefox"),
    join(home, "snap", "firefox", "common", ".mozilla", "firefox"),
    join(home, ".var", "app", "org.mozilla.firefox", ".mozilla", "firefox"),
  ];
}

/** Arc's folders on Windows: `Packages\TheBrowserCompany.Arc_<id>\LocalCache\Local\Arc`. */
function arcWindowsFolders(local: string): string[] {
  const packages = join(local, "Packages");
  return names(packages)
    .filter((name) => name.startsWith("TheBrowserCompany.Arc_"))
    .map((name) => join(packages, name, "LocalCache", "Local", "Arc"));
}

/** Arc's sidebar file where Arc itself runs (macOS, Windows); none on Linux. */
export function arcSidebars(where: Where): string[] {
  if (where.platform === "darwin") return [join(where.home, "Library", "Application Support", "Arc", "StorableSidebar.json")];
  if (where.platform === "win32") {
    const local = where.env.LOCALAPPDATA ?? join(where.home, "AppData", "Local");
    return arcWindowsFolders(local).map((dir) => join(dir, "StorableSidebar.json"));
  }
  return [];
}

function names(dir: string): string[] {
  try {
    return readdirSync(dir);
  } catch {
    return [];
  }
}

function isDir(path: string): boolean {
  try {
    return statSync(path).isDirectory();
  } catch {
    return false;
  }
}

/** A Chromium `User Data`'s profiles: `Default` and `Profile N` that hold bookmarks or history. */
function chromiumProfiles(browser: BrowserKind, root: string): FoundProfile[] {
  return names(root)
    .filter((name) => name === "Default" || /^Profile \d+$/.test(name))
    .filter((name) => existsSync(join(root, name, "Bookmarks")) || existsSync(join(root, name, "History")))
    .sort((a, b) => (a === "Default" ? -1 : b === "Default" ? 1 : a.localeCompare(b, undefined, { numeric: true })))
    .map((name) => ({ browser, label: name, dir: join(root, name) }));
}

/** A Firefox profiles folder's profiles: the folders with `places.sqlite`. */
function firefoxProfiles(browser: BrowserKind, root: string): FoundProfile[] {
  return names(root)
    .filter((name) => isDir(join(root, name)) && existsSync(join(root, name, "places.sqlite")))
    .sort()
    .map((name) => ({ browser, label: name.includes(".") ? name.slice(name.indexOf(".") + 1) : name, dir: join(root, name) }));
}

/** Every browser Toasti can read on this computer, with its profiles; Arc only where Arc runs. */
export function findBrowsers(where: Where = here()): FoundBrowser[] {
  const found: FoundBrowser[] = [];
  const add = (browser: BrowserKind, profiles: FoundProfile[]) => {
    if (profiles.length > 0) found.push({ browser, profiles });
  };
  const sidebar = arcSidebars(where).find((path) => existsSync(path));
  if (sidebar) {
    const root = chromiumRoots("arc", where).find((dir) => existsSync(join(dir, "Default")));
    add("arc", [{ browser: "arc", label: "Arc", dir: root ? join(root, "Default") : "", sidebar }]);
  }
  for (const browser of CHROMIUM_FAMILY) add(browser, chromiumRoots(browser, where).flatMap((root) => chromiumProfiles(browser, root)));
  for (const browser of FIREFOX_FAMILY) add(browser, firefoxRoots(browser, where).flatMap((root) => firefoxProfiles(browser, root)));
  if (where.platform === "darwin" && isDir(join(where.home, "Library", "Safari"))) {
    add("safari", [{ browser: "safari", label: "Safari", dir: join(where.home, "Library", "Safari") }]);
  }
  return found;
}

/**
 * Arc's files in a folder the person picked (copied from a Mac or a PC):
 * the folder with `StorableSidebar.json`, or Arc's folder above it, with its
 * `User Data/Default` profile when it came along. Null when there is none.
 */
export function arcFolder(folder: string): FoundProfile | null {
  for (const dir of [folder, join(folder, "Arc")]) {
    const sidebar = join(dir, "StorableSidebar.json");
    if (!existsSync(sidebar)) continue;
    const profile = join(dir, "User Data", "Default");
    return { browser: "arc", label: "Arc", dir: isDir(profile) ? profile : "", sidebar };
  }
  return null;
}
