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
import { BLUEBERRY } from "../palette.ts";
import { AGENT_SPACE_ICON } from "./space-icons.ts";
import { freeColor } from "./spaces.ts";
import type { BrowserState, Space } from "./types.ts";

/** The agent colour (Blueberry), as Spaces take colours. */
export const AGENT_SPACE_COLOR = BLUEBERRY.light;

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
    // A tab a page in the agent's tab opened comes shown (Chrome brings it in front): the
    // person's Space goes back to the tab they saw last, and Chrome shows it (`bridge/commands.ts`).
    return { ...space, tabs, active: space.active === tabId ? (lastSeen(tabs)?.id ?? null) : space.active };
  });
  // Chrome brought the agent's tab in front of the person's: it is asked to show theirs again.
  const wasShown = from.id === state.space && from.active === tabId;
  const back = wasShown ? (spaces.find((space) => space.id === from.id)?.active ?? null) : null;
  const engineWant = back !== null && back.startsWith("e") ? back : (state.engineWant ?? null);
  const home = spaces.find((space) => space.id === id);
  if (home) {
    spaces = spaces.map((space) => (space.id === id ? { ...space, tabs: [...space.tabs, tab], active: space.active ?? tab.id } : space));
  } else {
    spaces = [...spaces, { id, name: agent, color: AGENT_SPACE_COLOR, icon: AGENT_SPACE_ICON, cleanup: "off", folders: [], tabs: [tab], active: tab.id, agent: true }];
  }
  return { ...state, spaces, engineWant };
}

/** The tab shown last (`lastActive`), or the first. */
function lastSeen<T extends { lastActive?: number }>(tabs: T[]): T | undefined {
  return tabs.reduce<T | undefined>((best, tab) => (best === undefined || (tab.lastActive ?? -1) > (best.lastActive ?? -1) ? tab : best), undefined);
}

/**
 * Take over (the agent bar's button): the agent's Space becomes one of the
 * person's, with its tabs, named as it was, in a colour of its own, among
 * theirs, and they go to it. The agent is stopped by the hub; if it is
 * resumed, its next tab makes it a new Space.
 */
export function takeOverAgentSpace(state: BrowserState, agent: string): BrowserState {
  const from = state.spaces.find((space) => space.id === agentSpaceId(agent));
  if (!from) return state;
  const id = `s${state.nextId}`;
  const { agent: _, ...rest } = from;
  const made: Space = { ...rest, id, color: freeColor(state) };
  const others = state.spaces.filter((space) => space !== from);
  const agentsAt = others.findIndex((space) => space.agent);
  const spaces = agentsAt === -1 ? [...others, made] : [...others.slice(0, agentsAt), made, ...others.slice(agentsAt)];
  return { ...state, spaces, nextId: state.nextId + 1, space: id, selected: [] };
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
