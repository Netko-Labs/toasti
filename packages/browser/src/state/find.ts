/**
 * Find in page (❖F): the find bar's state. Chrome finds (the bridge's
 * `find`, `stopFind`) and says how many matches there are and which is
 * active (`findResult`); the bar shows it. It belongs to the tab it was
 * opened on and closes when another tab is shown.
 */
import type { Action, BrowserState, FindAction, FindState } from "./types.ts";

export function reduceFind(state: BrowserState, action: FindAction, shown: string | null): BrowserState {
  const find = state.find;
  switch (action.type) {
    case "openFind":
      if (shown === null) return state;
      // Open again on the same tab, it keeps its text (and the field takes the keys again).
      if (find && find.tab === shown) return { ...state, find: { ...find, focus: find.focus + 1 } };
      return { ...state, find: { tab: shown, query: "", matches: 0, active: 0, done: true, focus: 0 } };
    case "closeFind":
      return find ? { ...state, find: null } : state;
    case "findQuery":
      return find ? { ...state, find: { ...find, query: action.text, matches: 0, active: 0, done: action.text === "" } } : state;
    case "findStep":
      return state;
    case "findResult":
      if (!find || action.tab !== find.tab) return state;
      return { ...state, find: { ...find, matches: action.matches, active: action.active, done: action.final } };
  }
}

/** The bar closes when the tab it was opened on is no longer the one shown. */
export function settleFind(state: BrowserState, shown: string | null): BrowserState {
  return state.find && state.find.tab !== shown ? { ...state, find: null } : state;
}

export const isFindAction = (action: Action): action is FindAction =>
  action.type === "openFind" ||
  action.type === "closeFind" ||
  action.type === "findQuery" ||
  action.type === "findStep" ||
  action.type === "findResult";

/** What the bar says: "3 of 12", "No matches", or nothing before a search. */
export function findLabel(find: FindState): string {
  if (find.query === "") return "";
  if (find.matches === 0) return find.done ? "No matches" : "";
  return `${find.active} of ${find.matches}`;
}

export type { FindState };
