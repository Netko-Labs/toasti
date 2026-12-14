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

/**
 * Chrome's keys whose answer is a Views dialog, which the shell never shows:
 * they go to the shell, which does nothing with them, so Chrome never sees
 * them. F7 asks "Turn on caret browsing?" in a dialog that holds the
 * keyboard and can't be answered: the page took no more typing until a
 * restart.
 */
export const DROPPED_KEYS = ["f7"];

export function passKeys(platform: Platform): string[] {
  const held = shortcutKey(platform);
  const letters = held === "super" ? ["l", "t", "w", "s", "f", "g", "y", "j", "d", ","] : ["l", "t", "w", "f", "g", "j", "d", ","];
  // On Dashi ❖ chords reach Toasti as Ctrl chords (`holdsShortcutKey`): both are the shell's.
  const helds: string[] = platform === "dashi" ? ["super", "ctrl"] : [held];
  return [
    ...helds.flatMap((h) => letters.map((key) => `${h}+${key}`)),
    ...helds.flatMap((h) => [`${h}+shift+g`, `${h}+shift+t`]),
    // The keys to the next and previous page shown at once.
    ...helds.flatMap((h) => [`${h}+alt+right`, `${h}+alt+left`]),
    // "Split view with…".
    ...helds.map((h) => `${h}+\\`),
    // This Space's tabs, and the Spaces.
    ...helds.flatMap((h) => DIGITS.map((digit) => `${h}+${digit}`)),
    ...(platform === "dashi" ? [] : DIGITS.map((digit) => `${spaceKey(platform)}+${digit}`)),
    "ctrl+tab",
    "ctrl+shift+tab",
    "ctrl+shift+n",
    "ctrl+shift+m",
    ...DROPPED_KEYS,
  ];
}

/**
 * While a Glance shows, the keys that put it away skip every page: Escape closes it and ❖↩ keeps
 * it as a tab (`keyAction`), whichever page has the keyboard.
 */
export function glancePassKeys(platform: Platform): string[] {
  const helds: string[] = platform === "dashi" ? ["super", "ctrl"] : [shortcutKey(platform)];
  return ["escape", ...helds.map((h) => `${h}+enter`)];
}
