/**
 * press: keys in Dashi's notation ("❖S", "⇧Tab", "Ctrl+A", "Return",
 * several separated by spaces: "Tab Tab Return") as CDP key events, which
 * the page's renderer takes as the person's own (Enter submits a form). ❖ is
 * the platform's shortcut key: Command on macOS, Ctrl elsewhere.
 */
import { type DomKey, domKey, type PressChord } from "./page/keys.ts";

const MOD_SYMBOLS: Record<string, PressChord["mods"][number]> = { "❖": "super", "⌘": "super", "⌃": "ctrl", "⌥": "alt", "⇧": "shift" };
const MOD_WORDS: Record<string, PressChord["mods"][number]> = {
  cmd: "super",
  command: "super",
  super: "super",
  meta: "super",
  ctrl: "ctrl",
  control: "ctrl",
  alt: "alt",
  option: "alt",
  shift: "shift",
};
const NAMES: Record<string, string> = {
  enter: "Return",
  return: "Return",
  tab: "Tab",
  esc: "Escape",
  escape: "Escape",
  backspace: "BackSpace",
  delete: "Delete",
  del: "Delete",
  up: "Up",
  down: "Down",
  left: "Left",
  right: "Right",
  arrowup: "Up",
  arrowdown: "Down",
  arrowleft: "Left",
  arrowright: "Right",
  pageup: "Prior",
  pagedown: "Next",
  home: "Home",
  end: "End",
  space: "space",
};

/** One chord ("❖⇧T", "Ctrl+Shift+T"); null when it names no key. */
export function parseChord(text: string): PressChord | null {
  const mods = new Set<PressChord["mods"][number]>();
  let rest = text;
  for (;;) {
    const symbol = MOD_SYMBOLS[rest[0] ?? ""];
    if (symbol) {
      mods.add(symbol);
      rest = rest.slice(1);
      continue;
    }
    const word = /^([a-z]+)[+-](?=.)/i.exec(rest);
    const mod = word ? MOD_WORDS[word[1]?.toLowerCase() ?? ""] : undefined;
    if (word && mod) {
      mods.add(mod);
      rest = rest.slice(word[0].length);
      continue;
    }
    break;
  }
  if (!rest) return null;
  const named = NAMES[rest.toLowerCase()];
  const f = /^f([1-9]|1[0-2])$/i.exec(rest);
  const key = named ?? (f ? `F${f[1]}` : [...rest].length === 1 ? rest.toLowerCase() : null);
  if (!key) return null;
  return { mods: [...mods], key };
}

/** Space-separated chords; null when one of them names no key. */
export function parseKeys(text: string): PressChord[] | null {
  const chords = text.trim().split(/\s+/).filter(Boolean).map(parseChord);
  return chords.length > 0 && chords.every((c) => c !== null) ? (chords as PressChord[]) : null;
}

const MODIFIER_BITS = { alt: 1, ctrl: 2, meta: 4, shift: 8 };

/** The keyDown and keyUp events for a chord (`mac`: ❖ is Meta, else Ctrl). */
export function keyEvents(chord: PressChord, mac = process.platform === "darwin"): Record<string, unknown>[] {
  const dom = domKey(chord) as DomKey;
  let modifiers = 0;
  for (const mod of chord.mods) {
    if (mod === "super") modifiers |= mac ? MODIFIER_BITS.meta : MODIFIER_BITS.ctrl;
    else modifiers |= MODIFIER_BITS[mod];
  }
  const command = (modifiers & (MODIFIER_BITS.ctrl | MODIFIER_BITS.meta | MODIFIER_BITS.alt)) !== 0;
  const text = dom.key === "Enter" ? "\r" : !command && [...dom.key].length === 1 ? dom.key : undefined;
  const base = { key: dom.key, code: dom.code, windowsVirtualKeyCode: dom.keyCode, nativeVirtualKeyCode: dom.keyCode, modifiers };
  return [
    { type: text ? "keyDown" : "rawKeyDown", ...base, ...(text ? { text, unmodifiedText: text } : {}) },
    { type: "keyUp", ...base },
  ];
}
