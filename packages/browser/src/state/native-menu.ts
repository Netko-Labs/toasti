/**
 * A menu of the shell's as macOS draws it (`desktop.popupMenu`): its rows with a label the host
 * takes, shortcuts in its words, and ids that keep naming the same row while the rows change.
 */
import type { PopupMenuItem } from "@mirinjs/metal";

export type NativeRow =
  | { kind: "line" }
  | {
      kind: "item";
      /** What it is among its siblings, through every change of the rows. */
      key: string;
      label: string;
      /** As the shell writes it ("⌘⇧O"); words that are no shortcut aren't shown. */
      keys?: string | null | undefined;
      checked?: boolean;
      enabled?: boolean;
      /** What choosing it does; a submenu's rows have theirs. */
      run?: (() => void) | undefined;
      items?: readonly NativeRow[];
    };

/** The host's limits. */
const MAX_ROWS = 512;
const MAX_DEPTH = 4;
/** A page's title can be a paragraph, and a menu is as wide as its longest row. */
const MAX_LABEL = 60;

const MODIFIERS = [
  ["⌘", "Cmd"],
  ["⌃", "Ctrl"],
  ["⌥", "Alt"],
  ["⇧", "Shift"],
] as const;

/** "⌘⇧O" as the host reads it, "Cmd+Shift+O"; undefined for what isn't a shortcut with one character. */
export function nativeShortcut(keys: string | null | undefined): string | undefined {
  const [, held = "", key = ""] = /^([⌘⌃⌥⇧]+)([!-~])$/u.exec(keys ?? "") ?? [];
  if (!held) return undefined;
  return [...MODIFIERS.filter(([symbol]) => held.includes(symbol)).map(([, name]) => name), key.toUpperCase()].join("+");
}

export function nativeLabel(text: string): string {
  const characters = Array.from(text.toWellFormed().replace(/\p{Cc}+/gu, " ").trimEnd());
  if (characters.every((character) => !character.trim())) return "Untitled";
  return characters.length > MAX_LABEL ? `${characters.slice(0, MAX_LABEL - 1).join("").trimEnd()}…` : characters.join("");
}

/** The rows of one menu while it shows: what the host is sent, and what an id it answers does. */
export class NativeChoices {
  readonly #ids = new Map<string, string>();
  readonly #runs = new Map<string, () => void>();

  /** The rows as the host takes them, or null when there are too many for it. */
  items(rows: readonly NativeRow[]): PopupMenuItem[] | null {
    let left = MAX_ROWS;
    const convert = (level: readonly NativeRow[], path: string, depth: number): PopupMenuItem[] | null => {
      left -= level.length;
      if (left < 0 || depth > MAX_DEPTH || level.length === 0) return null;
      const seen = new Map<string, number>();
      const items: PopupMenuItem[] = [];
      for (const row of level) {
        if (row.kind === "line") {
          items.push({ type: "separator" });
          continue;
        }
        const nth = seen.get(row.key) ?? 0;
        seen.set(row.key, nth + 1);
        const place = JSON.stringify([path, row.key, nth]);
        const label = nativeLabel(row.label);
        const disabled = row.enabled === false;
        if (row.items) {
          const nested = convert(row.items, place, depth + 1);
          if (!nested) return null;
          items.push({ type: "submenu", label, disabled, items: nested });
          continue;
        }
        const id = this.#ids.get(place) ?? `row-${this.#ids.size}`;
        this.#ids.set(place, id);
        if (row.run) this.#runs.set(id, row.run);
        const shortcut = nativeShortcut(row.keys);
        items.push({ type: "command", id, label, disabled, checked: row.checked === true, ...(shortcut ? { shortcut } : {}) });
      }
      return items;
    };
    return convert(rows, "", 1);
  }

  /** Does what row `id` is for, though a change took the row away as it was chosen. */
  run(id: string): void {
    this.#runs.get(id)?.();
  }
}
