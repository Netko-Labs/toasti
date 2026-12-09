/**
 * Where the browser runs. Dashi first, not Dashi only (docs/decisions.md,
 * 2026-12-08): the same shell runs on macOS, Windows and other Linux
 * desktops, and whatever is Dashi's is found here at run time.
 */

export type Platform = "dashi" | "mac" | "windows" | "linux";

export function detectPlatform(
  env: Record<string, string | undefined> = process.env,
  os: string = process.platform,
): Platform {
  if (os === "darwin") return "mac";
  if (os === "win32") return "windows";
  const desktops = (env.XDG_CURRENT_DESKTOP ?? "").split(":");
  return desktops.includes("Dashi") ? "dashi" : "linux";
}

/** The key browser shortcuts are held with: ❖ on Dashi, ⌘ on macOS, Ctrl elsewhere. */
export type ShortcutKey = "super" | "ctrl";

export function shortcutKey(platform: Platform): ShortcutKey {
  return platform === "dashi" || platform === "mac" ? "super" : "ctrl";
}

/** How a shortcut is written on this platform: "❖L", "⌘L", "Ctrl+L". */
export function shortcutLabel(platform: Platform, key: string): string {
  const name = key.length === 1 ? key.toUpperCase() : key;
  if (platform === "dashi") return `❖${name}`;
  if (platform === "mac") return `⌘${name}`;
  return `Ctrl+${name}`;
}

/** Whether a key event holds this platform's shortcut key (and no other but Shift). */
export function holdsShortcutKey(
  platform: Platform,
  event: { ctrl: boolean; meta: boolean; alt: boolean },
): boolean {
  if (event.alt) return false;
  return shortcutKey(platform) === "super" ? event.meta && !event.ctrl : event.ctrl && !event.meta;
}
