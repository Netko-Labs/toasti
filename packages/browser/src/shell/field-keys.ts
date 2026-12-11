/**
 * The keys a focused field hands back (mirin's `TextInput` `onKeyPress`:
 * Escape, and ↑ and ↓ in a one-line field). A field keeps every key it
 * gets, so the window's keys (`keyAction` in `Shell.tsx`) never hear these
 * while one has the keyboard: each of the shell's fields passes them here,
 * and the shell takes them as the window's keys. Escape puts away the
 * command bar, find, a panel or a sheet; ↑ and ↓ move in the command bar's
 * list.
 */
import type { WindowKeyInfo } from "@mirinjs/metal";
import { createContext, useContext } from "react";

export type FieldKey = "Escape" | "ArrowUp" | "ArrowDown";

const NAMES: Record<FieldKey, string> = { Escape: "escape", ArrowUp: "up", ArrowDown: "down" };

/** A field's key as the window's key event, with nothing held. */
export function fieldKeyInfo(key: FieldKey): WindowKeyInfo {
  return { key: NAMES[key], ctrl: false, alt: false, shift: false, meta: false, repeat: false };
}

/** Where the shell's fields send the keys they hand back (`Shell.tsx` provides it). */
export const FieldKeysContext = createContext<(key: FieldKey) => void>(() => {});

/** A field's `onKeyPress`. */
export const useFieldKeys = (): ((key: FieldKey) => void) => useContext(FieldKeysContext);
