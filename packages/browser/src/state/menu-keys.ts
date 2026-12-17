/**
 * The keyboard in a menu or a list, one controller for all of them (a page's menu, a `<select>`'s
 * list, the shell's menus, a submenu): ↓ ↑ (and Tab, ⇧Tab, which stay inside) move the highlight
 * over the rows that can be chosen, skipping disabled ones and lines, round from the last to the
 * first; Home, End, Page Up and Page Down go to the first or last; Enter and Space choose; → opens a
 * row's submenu and ← or Escape closes it, Escape the menu itself; typing goes to the next row that
 * starts with what was typed (the same letter again goes on to the next one). The highlight is the
 * pointer's too: a hovered row is the highlighted one. Pure.
 */

/** A row as the keyboard sees it (lines are not rows). */
export interface KeyRow {
  label: string;
  enabled: boolean;
  /** It opens a submenu (→, Enter). */
  opens?: boolean;
}

/** What was typed lately, for typeahead. */
export interface Typed {
  text: string;
  at: number;
}

export const NOTHING_TYPED: Typed = { text: "", at: 0 };

/** Letters typed further apart than this start a new search. */
export const TYPEAHEAD_MS = 1000;

export interface MenuKey {
  key: string;
  text?: string;
  shift?: boolean;
  ctrl?: boolean;
  alt?: boolean;
  meta?: boolean;
}

/** What a key did: where the highlight is now, and what to do then. */
export interface MenuStep {
  active: number | null;
  typed: Typed;
  /** Choose the highlighted row, open its submenu, close this submenu, or close the menu. */
  then?: "choose" | "open" | "back" | "close";
}

/**
 * What `key` does in a menu of `rows` with `active` highlighted; null when it is not a menu's key
 * (a shortcut with ❖ or Ctrl), which the window then hears. `child`: this is a submenu.
 */
export function menuKey(rows: readonly KeyRow[], active: number | null, key: MenuKey, typed: Typed, now: number, child = false): MenuStep | null {
  const stay = { active, typed };
  if (key.ctrl || key.meta || key.alt) return null;
  switch (key.key) {
    case "down":
      return { active: next(rows, active, 1), typed: NOTHING_TYPED };
    case "up":
      return { active: next(rows, active, -1), typed: NOTHING_TYPED };
    case "tab":
      return { active: next(rows, active, key.shift ? -1 : 1), typed: NOTHING_TYPED };
    case "home":
    case "pageup":
      return { active: next(rows, null, 1), typed: NOTHING_TYPED };
    case "end":
    case "pagedown":
      return { active: next(rows, null, -1), typed: NOTHING_TYPED };
    case "enter":
    case "space": {
      // A space while a search is being typed is part of it ("Open in").
      if (key.key === "space" && typed.text && now - typed.at <= TYPEAHEAD_MS) return search(rows, active, " ", typed, now);
      const row = active === null ? undefined : rows[active];
      if (!row?.enabled) return stay;
      return { ...stay, then: row.opens ? "open" : "choose" };
    }
    case "right": {
      const row = active === null ? undefined : rows[active];
      return row?.enabled && row.opens ? { ...stay, then: "open" } : stay;
    }
    case "left":
      return child ? { ...stay, then: "back" } : stay;
    case "escape":
      return { ...stay, then: child ? "back" : "close" };
    default: {
      const text = key.text ?? "";
      if (text.length !== 1 || text.trim() === "") return stay;
      return search(rows, active, text, typed, now);
    }
  }
}

/** The next enabled row from `active` by `by` (round the end); from none, the first or the last. */
function next(rows: readonly KeyRow[], active: number | null, by: 1 | -1): number | null {
  const n = rows.length;
  if (n === 0) return null;
  let at = active ?? (by === 1 ? -1 : n);
  for (let i = 0; i < n; i++) {
    at = (((at + by) % n) + n) % n;
    if (rows[at]?.enabled) return at;
  }
  return active;
}

function search(rows: readonly KeyRow[], active: number | null, letter: string, typed: Typed, now: number): MenuStep {
  const fresh = now - typed.at > TYPEAHEAD_MS;
  const text = (fresh ? "" : typed.text) + letter.toLowerCase();
  const was = { text, at: now };
  // The same letter again goes on to the next row with it; more letters narrow from where it is.
  const repeated = [...text].every((c) => c === text[0]);
  const want = repeated ? text[0] ?? "" : text;
  const from = repeated ? (active ?? -1) + 1 : (active ?? 0);
  const n = rows.length;
  for (let i = 0; i < n; i++) {
    const at = (from + i) % n;
    const row = rows[at];
    if (row?.enabled && row.label.toLowerCase().startsWith(want)) return { active: at, typed: was };
  }
  return { active, typed: was };
}
