/**
 * Split view and Glance (docs/bridge.md, "Split view and Glance"): each page the shell shows is a
 * Chrome window of its own in an embed of its own. The page area's tab is the main window's; a
 * pane's tab shows beside it, a glance's over it. Pure: what to show, and the command bar's items
 * to try them until the redesign draws them.
 */
import { type Platform, shortcutLabel } from "../platform.ts";
import type { CommandItem } from "./commands.ts";
import { engineId } from "./engine-tabs.ts";
import { fitLayout, MAIN, nextPage, pagesIn, type SplitLayout } from "./split.ts";
import type { Action, BrowserState, Space, Tab, WaitingSplit } from "./types.ts";

/** The most pages a split shows: the page area's and three panes. */
export const MAX_PANES = 4;

/** A Space's panes, in its order, and its Glance (the newest, if Chrome somehow has two). */
export interface SpacePanes {
  panes: Tab[];
  glance: Tab | null;
}

export function panesOf(space: Space): SpacePanes {
  const panes = space.tabs.filter((tab) => tab.pane?.role === "pane");
  const glances = space.tabs.filter((tab) => tab.pane?.role === "glance");
  return { panes, glance: glances.at(-1) ?? null };
}

/**
 * The command bar's ways in: split the shown tab with the next one, swap, unsplit, and what a
 * Glance offers (close, keep as a tab, make a pane). With TOASTI_TRACE=1, a Glance of the shown page.
 */
export function paneItems(space: Space, shown: Tab | null, trace: boolean): CommandItem[] {
  if (!shown || engineId(shown.id) === null) return [];
  const { panes, glance } = panesOf(space);
  const items: CommandItem[] = [];
  const next = space.tabs.find((tab) => tab.id !== shown.id && !tab.pane && engineId(tab.id) !== null);
  if (next && panes.length < MAX_PANES - 1) {
    items.push({ id: "splitWith", group: "Actions", label: `Split with “${next.title || next.url}”`, icon: "plus", action: { type: "splitWith", tab: next.id } });
  }
  const layout = splitOf(space);
  if (layout && panes.length > 0) {
    const keyed = toLayoutPage(shown, keyedPage(space, shown)?.id ?? shown.id);
    const next = nextPage(layout, keyed);
    if (next !== null && layout.whole === undefined) {
      items.push({ id: "swapPages", group: "Actions", label: "Swap with the next pane", icon: "split", action: { type: "swapPages", a: keyed, b: next } });
    }
    items.push(
      layout.whole === undefined
        ? { id: "wholePage", group: "Actions", label: "Give this pane the whole page", icon: "split", action: { type: "wholePage", page: keyed } }
        : { id: "wholePage", group: "Actions", label: "Back to the split", icon: "split", action: { type: "wholePage", page: null } },
      { id: "unsplit", group: "Actions", label: "Unsplit", action: { type: "unsplit", tabs: panes.map((tab) => tab.id) } },
    );
    if (trace && layout.whole === undefined && "dir" in layout.tree) {
      items.push({ id: "debugResize", group: "Actions", label: "Debug: widen the first pane", detail: "Trace", action: { type: "resizeSplit", path: [], index: 0, by: 0.1 } });
    }
  }
  if (glance) {
    const close: Action = { type: "close", tab: glance.id };
    items.push(
      { id: "glanceClose", group: "Actions", label: "Close Glance", action: close },
      { id: "glanceKeep", group: "Actions", label: "Keep Glance as a tab", action: { type: "keepGlance", tab: glance.id } },
    );
    if (panes.length < MAX_PANES - 1) {
      items.push({ id: "glancePane", group: "Actions", label: "Show Glance beside the page", action: { type: "glanceToPane", tab: glance.id } });
    }
  } else if (trace && /^https?:/.test(shown.url)) {
    items.push({ id: "debugGlance", group: "Actions", label: "Debug: glance at this page", detail: "Trace", action: { type: "glance", url: shown.url, from: shown.id } });
  }
  return items;
}

/** The pages shown at once, in order: the page area's tab, its panes, then its Glance. */
export function pagesOf(space: Space, shown: Tab | null): Tab[] {
  if (!shown || shown.pane) return [];
  const { panes, glance } = panesOf(space);
  return [shown, ...panes, ...(glance ? [glance] : [])];
}

/** The page with the keys: the pane or Glance whose window Chrome has active, else the page area's. */
export function keyedPage(space: Space, shown: Tab | null): Tab | null {
  const pages = pagesOf(space, shown);
  return pages.find((tab) => tab.pane?.focused) ?? pages[0] ?? null;
}

/** Where `focusPane` sends the keys: `tab` itself, or the page after (`by: 1`) or before the one with them, round. */
export function paneToFocus(space: Space, shown: Tab | null, target: { tab?: string; by?: 1 | -1 }): string | null {
  const pages = pagesOf(space, shown);
  if (pages.length < 2) return null;
  if (target.tab !== undefined) return pages.some((tab) => tab.id === target.tab) ? target.tab : null;
  const from = pages.indexOf(keyedPage(space, shown) ?? pages[0]!);
  const by = target.by ?? 1;
  return pages[(from + by + pages.length) % pages.length]?.id ?? null;
}

/** How the next and previous page's keys are written: ❖⌥→ and ❖⌥←, Ctrl+Alt+→ elsewhere. */
export function paneKeyLabel(platform: Platform, by: 1 | -1): string {
  const arrow = by === 1 ? "→" : "←";
  return platform === "dashi" || platform === "mac" ? `${shortcutLabel(platform, "")}⌥${arrow}` : `Ctrl+Alt+${arrow}`;
}

/** "Focus “…”" for each page shown beside the one with the keys (the next with its key). */
export function focusPaneItems(space: Space, shown: Tab | null, platform: Platform): CommandItem[] {
  const pages = pagesOf(space, shown);
  if (pages.length < 2) return [];
  const keyed = keyedPage(space, shown);
  const next = paneToFocus(space, shown, { by: 1 });
  return pages
    .filter((tab) => tab.id !== keyed?.id)
    .map((tab) => ({
      id: `focusPane:${tab.id}`,
      group: "Actions" as const,
      label: `Focus “${tab.title || tab.url}”`,
      ...(tab.id === next ? { detail: paneKeyLabel(platform, 1) } : {}),
      action: { type: "focusPane", tab: tab.id } as Action,
    }));
}

/** The pages of a Space's split, as its layout names them: `MAIN`, then its panes' tabs. */
export function layoutPagesOf(space: Space): string[] {
  return [MAIN, ...panesOf(space).panes.map((tab) => tab.id)];
}

/** A Space's split as it shows now: its layout fitted to its panes, or none without panes. */
export function splitOf(space: Space): SplitLayout | null {
  return fitLayout(space.split, layoutPagesOf(space));
}

/** A tab as the layout names it: `MAIN` for the page area's tab, else its id. */
export function toLayoutPage(shown: Tab | null, tab: string): string {
  return shown && tab === shown.id ? MAIN : tab;
}

/** A layout's page as a tab: the page area's tab for `MAIN`. */
export function fromLayoutPage(shown: Tab | null, page: string): string | null {
  return page === MAIN ? (shown?.id ?? null) : page;
}

/**
 * After Chrome's tabs change: each Space's layout fitted to its panes (dropped without any), and
 * a split restored from the session put in place once Chrome shows all its panes, or dropped once
 * one of its tabs is gone.
 */
export function refitSplits(state: BrowserState): BrowserState {
  const waiting: WaitingSplit[] = [];
  const restored = new Map<string, SplitLayout>();
  for (const entry of state.splitsWaiting ?? []) {
    const space = state.spaces.find((s) => s.id === entry.space);
    if (!space) continue;
    const pages = pagesIn(entry.layout.tree).filter((page) => page !== MAIN);
    if (!pages.every((page) => space.tabs.some((tab) => tab.id === page))) continue;
    const panes = new Set(panesOf(space).panes.map((tab) => tab.id));
    if (pages.every((page) => panes.has(page))) restored.set(space.id, entry.layout);
    else waiting.push(entry);
  }
  let changed = waiting.length !== (state.splitsWaiting?.length ?? 0);
  const spaces = state.spaces.map((space) => {
    const split = fitLayout(restored.get(space.id) ?? space.split, layoutPagesOf(space)) ?? undefined;
    if (JSON.stringify(split) === JSON.stringify(space.split)) return space;
    changed = true;
    const { split: _, ...rest } = space;
    return split ? { ...rest, split } : rest;
  });
  if (!changed) return state;
  const { splitsWaiting: _, ...rest } = state;
  return { ...rest, spaces, ...(waiting.length > 0 ? { splitsWaiting: waiting } : {}) };
}
