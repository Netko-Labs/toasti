/**
 * An agent's own Space (docs/agents.md, "Where agents work"; decision 6):
 * every tab an agent opens lands there, never in the Space the person is
 * in. It is named after the agent, made on first use, wears the agent
 * colour, and goes when its last tab does.
 *
 * Which of Chrome's tabs an agent opened: the agent opens it over CDP and
 * the bridge reports it as a new tab, in either order. The bridge's `tabs`
 * carry each tab's DevTools target id (`target`), so `AgentTabPairer`
 * pairs the two exactly by it, whichever is heard first.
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

/** Pairs the tabs agents open (by DevTools target id) with Chrome's tabs, either heard first. */
export class AgentTabPairer {
  /** Opens not yet seen among Chrome's tabs: target id → agent. */
  #waiting = new Map<string, string>();
  /** Chrome's tabs now: target id → the shell's tab id. */
  #byTarget = new Map<string, string>();

  /** Chrome's tabs now (the shell's ids and their targets); answers the pairs made. */
  tabs(tabs: { id: string; target: string }[]): { tab: string; agent: string }[] {
    this.#byTarget = new Map(tabs.filter((t) => t.target !== "").map((t) => [t.target, t.id]));
    const out: { tab: string; agent: string }[] = [];
    for (const [target, agent] of this.#waiting) {
      const tab = this.#byTarget.get(target);
      if (tab === undefined) continue;
      this.#waiting.delete(target);
      out.push({ tab, agent });
    }
    return out;
  }

  /** An agent opened the tab with DevTools target `target`. */
  opened(target: string, agent: string): { tab: string; agent: string }[] {
    const tab = this.#byTarget.get(target);
    if (tab !== undefined) return [{ tab, agent }];
    this.#waiting.set(target, agent);
    return [];
  }
}
