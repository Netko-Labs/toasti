/**
 * Where the browser runs. Dashi first, not Dashi only (docs/decisions.md,
 * 2026-12-08): the same shell runs on macOS, Windows and other Linux
 * desktops, and whatever is Dashi's is found here at run time.
 */

import { release } from "node:os";

/** macOS 26 is Darwin 25. The host also checks the native class before using it. */
export const supportsLiquidGlass = process.platform === "darwin" && Number.parseInt(release(), 10) >= 25;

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

/** The Mac engine doesn't find, zoom, copy or put tabs to sleep yet. */
export const hasPageTools = (platform: Platform): boolean => platform !== "mac";

/** How a shortcut is written on this platform: "❖L", "⌘L", "Ctrl+L". */
export function shortcutLabel(platform: Platform, key: string): string {
  const name = key.length === 1 ? key.toUpperCase() : key;
  if (platform === "dashi") return `❖${name}`;
  if (platform === "mac") return `⌘${name}`;
  return `Ctrl+${name}`;
}

/** A shortcut with Shift, as this platform writes it: "❖⇧O", "⌘⇧O", "Ctrl+Shift+O". */
export function shiftShortcutLabel(platform: Platform, key: string): string {
  return shortcutLabel(platform, platform === "linux" || platform === "windows" ? `Shift+${key.toUpperCase()}` : `⇧${key.toUpperCase()}`);
}

/** Whether a key event holds this platform's shortcut key (and no other but Shift). */
export function holdsShortcutKey(
  platform: Platform,
  event: { ctrl: boolean; meta: boolean; alt: boolean },
): boolean {
  if (event.alt) return false;
  // Dashi's compositor hands an app outside Dashi's own kit each ❖ chord as the Ctrl chord
  // (its keymap's `super+*` → `ctrl+key`): there ❖L reaches Toasti as Ctrl+L.
  if (platform === "dashi") return event.meta !== event.ctrl;
  return shortcutKey(platform) === "super" ? event.meta && !event.ctrl : event.ctrl && !event.meta;
}

/**
 * Whether a key event holds the key Spaces are switched with (`spaceKey`).
 * Never on Dashi: its ⌃1–⌃9 are Dashi's own desktops and never reach an app,
 * and a Ctrl+digit that does is ❖ and the digit (the tabs').
 */
export function holdsSpaceKey(platform: Platform, event: { ctrl: boolean; meta: boolean; alt: boolean }): boolean {
  if (platform === "dashi") return false;
  return spaceKey(platform) === "ctrl" ? event.ctrl && !event.alt : event.alt && !event.ctrl;
}

/**
 * The key Spaces are switched with (⌃1–⌃9): Ctrl on Dashi and macOS, where
 * tabs take ❖ or ⌘; Alt elsewhere, where Ctrl+1–9 are the tabs'.
 */
export function spaceKey(platform: Platform): "ctrl" | "alt" {
  return platform === "dashi" || platform === "mac" ? "ctrl" : "alt";
}

/** How a Space's key is written: "⌃2", "Alt+2". */
export function spaceKeyLabel(platform: Platform, digit: number): string {
  return spaceKey(platform) === "ctrl" ? (platform === "windows" || platform === "linux" ? `Ctrl+${digit}` : `⌃${digit}`) : `Alt+${digit}`;
}

/** Ctrl+Shift and a letter (⌃⇧N, ⌃⇧M) on every platform. */
export function ctrlShiftLabel(platform: Platform, key: string): string {
  return platform === "dashi" || platform === "mac" ? `⌃⇧${key}` : `Ctrl+Shift+${key}`;
}
