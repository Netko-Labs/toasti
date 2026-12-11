/**
 * What Chrome is asked to do for a shell action, read against the state
 * before it. The reducer moves the shell's own state (Spaces, overlays, the
 * shown tab); Chrome changes the tabs and reports them back.
 */
import { toUrl } from "../state/address.ts";
import { engineId } from "../state/engine-tabs.ts";
import { activeTab, currentSpace } from "../state/reduce.ts";
import type { Action, BrowserState } from "../state/types.ts";
import type { EngineCommand } from "./protocol.ts";

export function engineCommands(state: BrowserState, action: Action): EngineCommand[] {
  const shown = activeTab(state);
  const shownId = shown ? engineId(shown.id) : null;
  const finding = state.find ? engineId(state.find.tab) : null;
  const find = findCommands(state, action, finding);
  if (find !== null) return find;
  // Showing another tab closes the find bar (`settleFind`): Chrome stops finding in the old one.
  const stop: EngineCommand[] = finding !== null ? [{ type: "stopFind", tab: finding }] : [];
  const leaving = (commands: EngineCommand[]): EngineCommand[] =>
    commands.some((c) => c.type === "activate" && c.tab !== finding) ? [...stop, ...commands] : commands;
  return leaving(tabCommands(state, action, shownId));
}

function findCommands(state: BrowserState, action: Action, finding: number | null): EngineCommand[] | null {
  const find = state.find;
  switch (action.type) {
    case "findQuery":
      if (!find || finding === null) return [];
      return action.text === "" ? [{ type: "stopFind", tab: finding }] : [{ type: "find", tab: finding, text: action.text }];
    case "findStep":
      if (!find || finding === null || find.query === "") return [];
      return [{ type: "find", tab: finding, text: find.query, forward: action.by === 1 }];
    case "closeFind":
      return finding === null ? [] : [{ type: "stopFind", tab: finding }];
    case "openFind":
    case "findResult":
      return [];
    default:
      return null;
  }
}

function tabCommands(state: BrowserState, action: Action, shownId: number | null): EngineCommand[] {
  const on = (type: "activate" | "close", id: string | null | undefined): EngineCommand[] => {
    const tab = id ? engineId(id) : null;
    return tab === null ? [] : [{ type, tab }];
  };
  switch (action.type) {
    case "activate":
      return on("activate", action.tab);
    case "close":
      return on("close", action.tab);
    case "go": {
      const url = toUrl(action.text);
      if (url === null) return [];
      return action.newTab || shownId === null ? [{ type: "go", url }] : [{ type: "go", url, tab: shownId }];
    }
    case "openPin": {
      const pin = state.pins.find((p) => p.id === action.pin);
      if (!pin) return [];
      const open = currentSpace(state).tabs.find((tab) => tab.url === pin.url);
      return open ? on("activate", open.id) : [{ type: "go", url: pin.url }];
    }
    case "switchSpace":
      return on("activate", state.spaces.find((space) => space.id === action.space)?.active);
    case "cycle": {
      const space = currentSpace(state);
      const index = space.tabs.findIndex((tab) => tab.id === space.active);
      if (space.tabs.length < 2 || index === -1) return [];
      return on("activate", space.tabs[(index + action.by + space.tabs.length) % space.tabs.length]?.id);
    }
    case "back":
    case "forward":
    case "reload":
    case "stop":
      return shownId === null ? [] : [{ type: action.type, tab: shownId }];
    default:
      return [];
  }
}
