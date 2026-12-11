/**
 * The shell's shortcuts that skip the page while it has the keyboard
 * (mirin's `<Embed passKeys>`): the page gets every other key. They are
 * the shortcuts `keyAction` (`Shell.tsx`) takes; where Ctrl is the
 * shortcut key, the page keeps Ctrl+S (save) and Ctrl+Y (redo), which web
 * apps use, and the shell's ❖S and ❖Y wait for the shell to have the keys.
 * On Dashi, ❖ chords arrive as Ctrl chords (Dashi's keymap), so both are listed.
 */
import { type Platform, shortcutKey, spaceKey } from "../platform.ts";

const DIGITS = ["1", "2", "3", "4", "5", "6", "7", "8", "9"];

export function passKeys(platform: Platform): string[] {
  const held = shortcutKey(platform);
  const letters = held === "super" ? ["l", "t", "w", "s", "f", "g", "y", "j", ","] : ["l", "t", "w", "f", "g", "j", ","];
  // On Dashi ❖ chords reach Toasti as Ctrl chords (`holdsShortcutKey`): both are the shell's.
  const helds: string[] = platform === "dashi" ? ["super", "ctrl"] : [held];
  return [
    ...helds.flatMap((h) => letters.map((key) => `${h}+${key}`)),
    ...helds.flatMap((h) => [`${h}+shift+g`, `${h}+shift+t`]),
    // This Space's tabs, and the Spaces.
    ...helds.flatMap((h) => DIGITS.map((digit) => `${h}+${digit}`)),
    ...(platform === "dashi" ? [] : DIGITS.map((digit) => `${spaceKey(platform)}+${digit}`)),
    "ctrl+tab",
    "ctrl+shift+tab",
    "ctrl+shift+n",
    "ctrl+shift+m",
  ];
}
