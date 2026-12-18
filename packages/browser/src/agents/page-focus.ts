/**
 * Chrome's own keyboard focus for the page the shell shows. mirin's embed gives the page's window
 * the keys and tells Chrome it is active, but inside Chrome the keyboard stays where it was (its
 * hidden toolbar) until a press on the page: nothing in the bridge moves it there. A desk has a
 * pointer for that press; a TV's remote has the direction buttons, which then scroll nothing.
 * Until the bridge has a command for it (a Chromium change), DevTools' `Page.bringToFront` does it:
 * it activates the page's tab, which is the one shown already, and focuses its contents.
 */
import type { BrowserTab } from "./browser.ts";

const WAIT_MS = 2000;

/** What `focusShownPage` needs of the agents' hub (`AgentHub`). */
export interface PageFocusHub {
  browser: { list(): BrowserTab[]; send(tab: BrowserTab, method: string, params?: Record<string, unknown>, timeoutMs?: number): Promise<unknown> } | null;
  shown: (() => string | null | undefined) | undefined;
}

/** Asks Chrome to focus the shown page; false when there is no page to ask for (one of the shell's own, or Chrome not ready). */
export function focusShownPage(hub: PageFocusHub): boolean {
  const target = hub.shown?.();
  const tab = target ? hub.browser?.list().find((each) => each.targetId === target) : undefined;
  if (!hub.browser || !tab) return false;
  // A page that is gone or busy answers late or not at all: the keys stay where they were.
  hub.browser.send(tab, "Page.bringToFront", {}, WAIT_MS).catch(() => {});
  return true;
}
