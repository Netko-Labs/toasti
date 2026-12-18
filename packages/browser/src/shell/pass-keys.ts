/**
 * The shell's shortcuts that skip the page while it has the keyboard
 * (mirin's `<Embed passKeys>`): the page gets every other key. They are
 * read off `keyAction` (`Shell.tsx`) itself, so nothing is listed twice;
 * where Ctrl is the shortcut key, the page keeps Ctrl+S (save) and Ctrl+Y
 * (redo), which web apps use, and the shell's ❖S and ❖Y wait for the
 * shell to have the keys. On Dashi, ❖ chords arrive as Ctrl chords
 * (Dashi's keymap), so both are the shell's.
 */
import type { WindowKeyInfo } from "@mirinjs/metal";
import { type Platform, shortcutKey } from "../platform.ts";
import { reduce } from "../state/reduce.ts";
import { stubState } from "../state/stub.ts";
import type { BrowserState } from "../state/types.ts";
import { keyAction } from "./Shell.tsx";

const DIGITS = ["1", "2", "3", "4", "5", "6", "7", "8", "9"];

/**
 * Chrome's keys whose answer is a Views dialog, which the shell never shows:
 * they go to the shell, which does nothing with them, so Chrome never sees
 * them. F7 asks "Turn on caret browsing?" in a dialog that holds the
 * keyboard and can't be answered: the page took no more typing until a
 * restart.
 */
export const DROPPED_KEYS = ["f7"];

/** The keys a page keeps where Ctrl is the shortcut key: save and redo, which web apps use. */
export const PAGE_KEEPS = ["ctrl+s", "ctrl+y"];

const LETTERS = "abcdefghijklmnopqrstuvwxyz".split("");
const OTHERS = ["0", ...DIGITS, ",", ".", "/", ";", "'", "[", "]", "\\", "-", "=", "`", "tab", "enter", "left", "right", "up", "down", "home", "end", "pageup", "pagedown", "delete", "backspace", "space"];
const FKEYS = Array.from({ length: 12 }, (_, i) => `f${i + 1}`);
const MODS = ["super", "ctrl", "alt", "shift"] as const;

/** Every chord with a modifier other than Shift alone (the keys a page types are never the shell's), and F1–F12. */
function chords(): string[] {
  const out: string[] = [];
  for (let bits = 1; bits < 16; bits++) {
    const held = MODS.filter((_, i) => bits & (1 << i));
    if (held.length === 1 && held[0] === "shift") continue;
    for (const key of [...LETTERS, ...OTHERS, ...FKEYS]) out.push([...held, key].join("+"));
  }
  return [...out, ...FKEYS];
}

/** An accelerator ("super+shift+g") as the key `onWindowKeyDown` gives the shell. */
export function keyOf(accelerator: string): WindowKeyInfo {
  const parts = accelerator.split("+");
  // "ctrl++" is not a chord here; the key is the last part.
  return {
    key: parts.at(-1) ?? "",
    ctrl: parts.includes("ctrl"),
    meta: parts.includes("super"),
    alt: parts.includes("alt"),
    shift: parts.includes("shift"),
    repeat: false,
  } as WindowKeyInfo;
}

/**
 * Where every conditional shortcut has something to do: a web page shown, a tab closed (❖⇧T),
 * Find open (❖G), Chrome's bookmarks (❖D). Escape is left out of the chords: what it does
 * depends on the moment, so it skips the page only when it does something (`livePassKeys`).
 */
function probe(): BrowserState {
  const stub = stubState();
  const home = stub.spaces[0];
  const last = home?.tabs.at(-1);
  const closed = last ? reduce(stub, { type: "close", tab: last.id }) : stub;
  return reduce(closed, { type: "openFind" });
}

const kept = new Map<Platform, string[]>();

/**
 * The shell's shortcuts, which skip the page while it has the keyboard (mirin's `<Embed
 * passKeys>`): every chord `keyAction` acts on where each of them has something to do, so a
 * shortcut the shell gains skips the page with it (Chrome would otherwise take it, as it took
 * ❖⇧O for its bookmarks, and never tell the shell). Where Ctrl is the shortcut key the page keeps
 * Ctrl+S and Ctrl+Y (`PAGE_KEEPS`). F7 goes to the shell too, which drops it (`DROPPED_KEYS`).
 */
export function passKeys(platform: Platform): string[] {
  const known = kept.get(platform);
  if (known) return known;
  const state = probe();
  const keeps = shortcutKey(platform) === "ctrl" && platform !== "dashi" ? PAGE_KEEPS : [];
  const keys = chords().filter((chord) => !keeps.includes(chord) && keyAction(state, platform, keyOf(chord)) !== null);
  const all = [...new Set([...keys, ...DROPPED_KEYS])];
  kept.set(platform, all);
  return all;
}

/**
 * The keys that skip the page only now, because the shell does something with them now: Escape
 * (leaving Zen, closing Find or a Glance, putting the peeking sidebar away) and ❖↩ (keeping a
 * Glance as a tab).
 */
export function livePassKeys(state: BrowserState, platform: Platform): string[] {
  const helds: string[] = platform === "dashi" ? ["super", "ctrl"] : [shortcutKey(platform)];
  return ["escape", ...helds.map((h) => `${h}+enter`)].filter((chord) => keyAction(state, platform, keyOf(chord)) !== null);
}
