/**
 * The shell's shortcuts that skip the page while it has the keyboard
 * (mirin's `<Embed passKeys>`): the page gets every other key. They are
 * the shortcuts `keyAction` (`Shell.tsx`) takes; where Ctrl is the
 * shortcut key, the page keeps Ctrl+S (save) and Ctrl+Y (redo), which web
 * apps use, and the shell's ❖S and ❖Y wait for the shell to have the keys.
 */
import { type Platform, shortcutKey, spaceKey } from "../platform.ts";

const DIGITS = ["1", "2", "3", "4", "5", "6", "7", "8", "9"];

export function passKeys(platform: Platform): string[] {
  const held = shortcutKey(platform);
  const letters = held === "super" ? ["l", "t", "w", "s", "f", "g", "y", "j", ","] : ["l", "t", "w", "f", "g", "j", ","];
  return [
    ...letters.map((key) => `${held}+${key}`),
    `${held}+shift+g`,
    // This Space's tabs, and the Spaces.
    ...DIGITS.map((digit) => `${held}+${digit}`),
    ...DIGITS.map((digit) => `${spaceKey(platform)}+${digit}`),
    "ctrl+tab",
    "ctrl+shift+tab",
    "ctrl+shift+n",
    "ctrl+shift+m",
  ];
}
