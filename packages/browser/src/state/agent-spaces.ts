/**
 * An agent's own Space (docs/agents.md, "Where agents work"; decision 6):
 * every tab an agent opens lands there, never in the Space the person is
 * in. It is named after the agent, made on first use, wears the agent
 * colour, and goes when its last tab does.
 *
 * Which of Chrome's tabs an agent opened: the agent opens it over CDP and
 * the bridge reports it as a new tab, in either order, with nothing shared
 * between the two ids yet (the bridge's `tabs` will carry each tab's DevTools
 * target, docs/agents.md, "How it's built"). Until then `AgentTabMatcher`
 * pairs each agent's open with the next new tab that appears in the
 * background within a moment, either side first.
 */
import type { BrowserState, Space } from "./types.ts";

/** The agent colour (#6E56CF), as Spaces take colours. */
export const AGENT_SPACE_COLOR = "#6E56CF";

export const agentSpaceId = (agent: string): string => `agent:${agent}`;

/** Moves a tab into the agent's Space, making it first if need be; the Space the person is in stays. */
export function placeAgentTab(state: BrowserState, tabId: string, agent: string): BrowserState {
  const id = agentSpaceId(agent);
  const from = state.spaces.find((space) => space.tabs.some((tab) => tab.id === tabId));
  const tab = from?.tabs.find((t) => t.id === tabId);
  if (!from || !tab || from.id === id) return state;
  let spaces: Space[] = state.spaces.map((space) => {
    if (space !== from) return space;
    const tabs = space.tabs.filter((t) => t.id !== tabId);
    return { ...space, tabs, active: space.active === tabId ? (tabs[0]?.id ?? null) : space.active };
  });
  const home = spaces.find((space) => space.id === id);
  if (home) {
    spaces = spaces.map((space) => (space.id === id ? { ...space, tabs: [...space.tabs, tab], active: space.active ?? tab.id } : space));
  } else {
    spaces = [...spaces, { id, name: agent, color: AGENT_SPACE_COLOR, icon: null, cleanup: "off", folders: [], tabs: [tab], active: tab.id, agent: true }];
  }
  return { ...state, spaces };
}

/** Agents' Spaces with no tabs left go (the person's own stay, empty or not). */
export function dropEmptyAgentSpaces(state: BrowserState): BrowserState {
  const spaces = state.spaces.filter((space) => !space.agent || space.tabs.length > 0 || space.id === state.space);
  return spaces.length === state.spaces.length ? state : { ...state, spaces };
}

/** Pairs agents' opens with new background tabs, either first, within `windowMs`. */
export class AgentTabMatcher {
  #known: Set<string> | null = null;
  #tabs: { id: string; at: number }[] = [];
  #opens: { agent: string; at: number }[] = [];

  constructor(private readonly windowMs = 3000) {}

  /** Chrome's tabs now (the shell's ids and whether each shows); answers the pairs made. */
  tabs(tabs: { id: string; active: boolean }[], now = Date.now()): { tab: string; agent: string }[] {
    const known = this.#known;
    this.#known = new Set(tabs.map((t) => t.id));
    // The first report is the tabs Toasti started with: nobody's.
    if (known) for (const tab of tabs) if (!known.has(tab.id) && !tab.active) this.#tabs.push({ id: tab.id, at: now });
    return this.#pair(now);
  }

  /** An agent opened a tab. */
  opened(agent: string, now = Date.now()): { tab: string; agent: string }[] {
    this.#opens.push({ agent, at: now });
    return this.#pair(now);
  }

  #pair(now: number): { tab: string; agent: string }[] {
    const fresh = (item: { at: number }) => now - item.at <= this.windowMs;
    this.#tabs = this.#tabs.filter(fresh);
    this.#opens = this.#opens.filter(fresh);
    const out: { tab: string; agent: string }[] = [];
    while (this.#tabs.length > 0 && this.#opens.length > 0) {
      const tab = this.#tabs.shift() as { id: string };
      const open = this.#opens.shift() as { agent: string };
      out.push({ tab: tab.id, agent: open.agent });
    }
    return out;
  }
}
