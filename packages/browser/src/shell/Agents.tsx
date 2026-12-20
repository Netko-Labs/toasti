/**
 * Agents in the window (docs/agents.md; the canvas's "An agent connects"
 * and "An agent's Space"): the sheet that asks the person the first time an
 * agent connects, or when it needs a scope it lacks, the bar that says
 * what an agent is doing, with Take over, Stop and its activity log (the
 * canvas's "Activity log", as a sheet), and the working dot on its Space's
 * pill (`SpacesRow.tsx`). All Metal, over the page. Every agent wears the
 * one agent colour, told apart by its name and letter.
 */
import { ScrollView, Text, View } from "@mirinjs/metal";
import { createContext, type RefObject, useEffect, useMemo, useState } from "react";
import { type ActivityTone, activityRow } from "../agents/activity.ts";
import { type Ask, type Answer, DEFAULT_SCOPES, SCOPE_NAMES, type Scope } from "../agents/consent.ts";
import type { AgentHub, AgentsSnapshot, AgentView } from "../agents/server.ts";
import { CLI_CLIENT } from "../agents/mcp.ts";
import type { Engine } from "../bridge/engine.ts";
import { BLUEBERRY, swatch } from "../palette.ts";
import { AgentTabPairer, agentSpaceId } from "../state/agent-spaces.ts";
import { closedEntry } from "../state/spaces.ts";
import { engineId, tabId } from "../state/engine-tabs.ts";
import { activeTab } from "../state/reduce.ts";
import type { Action, BrowserState } from "../state/types.ts";
import { SWITCH_OFF, useTheme } from "../theme.ts";
import { Icon } from "./icons.tsx";

/** Blueberry, the agents' colour, with white on it. */
export const AGENT_COLOR = BLUEBERRY.light;
const SKY = swatch("sky");
const JAM = swatch("jam");
const MARMALADE = swatch("marmalade");
/** How long the bar stays after an agent's last call. */
const BAR_LINGER_MS = 8000;
/** How long the working dot stays after a call: an agent thinks between calls, and the dot shouldn't blink with each. */
const WORKING_LINGER_MS = 5000;

const SCOPE_NOTES: Record<Scope, string> = {
  read: "Tabs, page text, screenshots",
  act: "Open, click, type, close tabs",
  devtools: "Console and network (no bodies)",
  inspect: "Run scripts in pages",
};

/**
 * Ties the hub to the shell: a tab an agent opens goes to its Space
 * (`agent-spaces.ts`), and agents' list_browser_spaces reads the shell's.
 */
export function useAgentSpaces(
  hub: AgentHub | undefined,
  engine: Engine | undefined,
  apply: (action: Action) => void,
  latest: RefObject<BrowserState>,
): void {
  useEffect(() => {
    if (!hub || !engine) return;
    hub.spaces = () =>
      latest.current.spaces.map((space) => ({ id: space.id, name: space.name, tabs: space.tabs.length, shown: space.id === latest.current.space }));
    // The page the shell shows, by its DevTools target: the agents' "tab in front".
    let targets = new Map<string, string>();
    // Null: the shell shows one of its own pages; undefined: Chrome hasn't said the tab's target yet.
    hub.shown = () => {
      const tab = activeTab(latest.current);
      if (!tab || engineId(tab.id) === null) return null;
      return targets.get(tab.id) || undefined;
    };
    hub.closing = (target) => {
      const tab = [...targets].find(([, t]) => t === target)?.[0];
      const entry = tab ? closedEntry(latest.current, tab, Date.now()) : null;
      return entry ? () => apply({ type: "rememberClosed", entry }) : undefined;
    };
    const pairer = new AgentTabPairer();
    const place = (pairs: { tab: string; agent: string }[]) => {
      for (const pair of pairs) {
        apply({ type: "agentTab", tab: pair.tab, agent: pair.agent });
        // An agent's tab starts muted (docs/decisions.md, 2026-12-11): one click on its speaker unmutes it.
        const id = engineId(pair.tab);
        if (id !== null && engine.features().has("mute")) {
          engine.send({ type: "mute", tab: id, muted: true });
          apply({ type: "mute", tab: pair.tab, muted: true });
        }
      }
    };
    const offTabs = engine.onTabs((tabs) => {
      targets = new Map(tabs.map((t) => [tabId(t.id), t.target]));
      place(pairer.tabs(tabs.map((t) => ({ id: tabId(t.id), target: t.target }))));
    });
    const offOpen = hub.onAgentTab((tab, agent) => place(pairer.opened(tab.targetId, agent)));
    return () => {
      offTabs();
      offOpen();
      hub.spaces = undefined;
      hub.shown = undefined;
      hub.closing = undefined;
    };
  }, [hub, engine, apply, latest]);
}

const NO_AGENTS: AgentsSnapshot = { asks: [], agents: [] };

function useAgents(hub: AgentHub | undefined): AgentsSnapshot {
  const [snapshot, setSnapshot] = useState(() => hub?.snapshot() ?? NO_AGENTS);
  useEffect(() => {
    if (!hub) return;
    setSnapshot(hub.snapshot());
    return hub.onChange(() => setSnapshot(hub.snapshot()));
  }, [hub]);
  return snapshot;
}

/** The agents' Spaces whose agent is at work: their pills wear the working dot (`SpacesRow.tsx`). */
export const WorkingSpaces = createContext<ReadonlySet<string>>(new Set());

/** An agent is at work while a call runs and a little after, unless it was stopped. */
export const isWorking = (agent: AgentView, now: number): boolean =>
  !agent.stopped && (agent.working || now - agent.lastActive < WORKING_LINGER_MS);

/** The Space ids for `WorkingSpaces`. */
export function useWorkingSpaces(hub: AgentHub | undefined): ReadonlySet<string> {
  const snapshot = useAgents(hub);
  const now = useNow(snapshot.agents.some((agent) => isWorking(agent, Date.now())));
  const ids = snapshot.agents.filter((agent) => isWorking(agent, now)).map((agent) => agentSpaceId(agent.name));
  const key = ids.join("\n");
  // The same set while the same agents work, so the row doesn't redraw for nothing.
  // biome-ignore lint/correctness/useExhaustiveDependencies: keyed by the ids' text.
  return useMemo(() => new Set(ids), [key]);
}

/** A clock that ticks while something waits on it (the bar's linger). */
function useNow(active: boolean): number {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    if (!active) return;
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [active]);
  return now;
}

export function AgentsLayer({ hub, dispatch }: { hub: AgentHub; dispatch: (action: Action) => void }): React.ReactElement | null {
  const snapshot = useAgents(hub);
  const [logOf, setLogOf] = useState<string | null>(null);
  const shown = snapshot.agents.filter((a) => a.working || a.stopped || Date.now() - a.lastActive < BAR_LINGER_MS);
  const now = useNow(shown.length > 0);
  const bars = snapshot.agents.filter((a) => a.working || a.stopped || now - a.lastActive < BAR_LINGER_MS);
  const ask = snapshot.asks[0];
  const logged = snapshot.agents.find((a) => a.key === logOf);
  if (!ask && bars.length === 0 && !logged) return null;
  return (
    <>
      {bars.length > 0 ? (
        <View style={{ position: "absolute", top: 16, left: 0, right: 0, alignItems: "center", gap: 8 }}>
          {bars.map((agent) => (
            <AgentBar
              key={agent.key}
              agent={agent}
              onStop={() => hub.stop(agent.key)}
              onResume={() => hub.resume(agent.key)}
              onTakeOver={() => {
                hub.takeOver(agent.key);
                dispatch({ type: "takeOverAgentSpace", agent: agent.name });
              }}
              onActivity={() => setLogOf(agent.key)}
            />
          ))}
        </View>
      ) : null}
      {logged && !ask ? <ActivitySheet hub={hub} agent={logged} onClose={() => setLogOf(null)} /> : null}
      {ask ? <ConsentSheet key={ask.id} ask={ask} onAnswer={(answer, scopes) => hub.answer(ask.id, answer, scopes)} /> : null}
    </>
  );
}

/** An agent's mark: the robot, bare, in Blueberry (no tile). */
function Letter({ name, size }: { name: string; size: number }): React.ReactElement {
  const theme = useTheme();
  return (
    <View accessibilityLabel={name} style={{ width: size, height: size, alignItems: "center", justifyContent: "center", flexShrink: 0 }}>
      <Icon name="robot" size={Math.round(size * 0.72)} color={theme.agentInk} weight="fill" />
    </View>
  );
}

function Button({ label, onPress, fill, ink }: { label: string; onPress: () => void; fill?: string; ink?: string }): React.ReactElement {
  const theme = useTheme();
  return (
    <View
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      style={{
        height: 36,
        paddingHorizontal: 16,
        borderRadius: 18,
        justifyContent: "center",
        backgroundColor: fill ?? theme.field,
        hoverBackgroundColor: fill ? undefined : theme.fieldHover,
      }}
    >
      <Text style={{ fontSize: 13, fontWeight: "semibold", color: ink ?? theme.ink }}>{label}</Text>
    </View>
  );
}

function AgentBar({
  agent,
  onStop,
  onResume,
  onTakeOver,
  onActivity,
}: {
  agent: AgentView;
  onStop: () => void;
  onResume: () => void;
  onTakeOver: () => void;
  onActivity: () => void;
}): React.ReactElement {
  const theme = useTheme();
  const status = agent.tookOver
    ? "You took over: its tabs are yours"
    : agent.stopped
      ? "Stopped: its calls wait for you"
      : (agent.step ?? (agent.working ? "Working" : "Done"));
  return (
    <View
      accessibilityRole="status"
      accessibilityLabel={`${agent.name}: ${status}`}
      style={{
        width: 560,
        height: 52,
        flexDirection: "row",
        alignItems: "center",
        gap: 12,
        paddingHorizontal: 8,
        borderRadius: 16,
        backgroundColor: theme.panel,
        borderWidth: 1.5,
        borderColor: AGENT_COLOR,
        shadow: "lg",
      }}
    >
      <Letter name={agent.name} size={36} />
      <View style={{ flex: 1, gap: 2 }}>
        <Text numberOfLines={1} style={{ fontSize: 13, fontWeight: "semibold", color: theme.ink }}>
          {`${agent.name} · in ${agent.name}’s Space`}
        </Text>
        <Text numberOfLines={1} style={{ fontSize: 12, color: theme.mute }}>
          {status}
        </Text>
      </View>
      <Button label="Activity" onPress={onActivity} />
      {agent.stopped ? null : <Button label="Take over" onPress={onTakeOver} />}
      {agent.stopped ? <Button label="Resume" onPress={onResume} /> : <Button label="Stop" onPress={onStop} fill={JAM.light} ink="#FFFFFF" />}
    </View>
  );
}

/** A result's ink, at ≥4.5:1 on the panel in Light and Dark (the canvas's OK, Asked once, Refused). */
function toneInk(tone: ActivityTone, dark: boolean, mute: string): string {
  switch (tone) {
    case "ok":
      return dark ? SKY.dark : SKY.light;
    case "asked":
      return dark ? MARMALADE.dark : MARMALADE.light;
    case "refused":
      return dark ? JAM.dark : JAM.light;
    case "none":
      return mute;
  }
}

/** The agent's activity log (docs/agents.md, "Activity log"), newest first, from the agent bar. */
function ActivitySheet({ hub, agent, onClose }: { hub: AgentHub; agent: AgentView; onClose: () => void }): React.ReactElement {
  const theme = useTheme();
  const [records, setRecords] = useState(() => hub.activity(agent.key));
  useEffect(() => {
    setRecords(hub.activity(agent.key));
    return hub.onChange(() => setRecords(hub.activity(agent.key)));
  }, [hub, agent.key]);
  const title = `${agent.name}’s activity`;
  return (
    <View style={{ position: "absolute", top: 0, left: 0, right: 0, bottom: 0, alignItems: "center", justifyContent: "center" }}>
      <View accessibilityLabel="Close" onPress={onClose} style={{ position: "absolute", top: 0, left: 0, right: 0, bottom: 0, backgroundColor: theme.scrim }} />
      <View
        accessibilityRole="dialog"
        accessibilityLabel={title}
        style={{
          width: 640,
          height: 460,
          padding: 20,
          gap: 12,
          borderRadius: 16,
          backgroundColor: theme.panel,
          borderWidth: 1,
          borderColor: theme.line,
          shadow: "xl",
        }}
      >
        <View style={{ flexDirection: "row", alignItems: "center", gap: 12 }}>
          <Letter name={agent.name} size={32} />
          <View style={{ flex: 1, gap: 2 }}>
            <Text style={{ fontSize: 16, fontFamily: "display", fontWeight: "bold", color: theme.ink }}>{title}</Text>
            <Text style={{ fontSize: 12, color: theme.mute }}>Every call and answer, newest first. Kept on this computer only.</Text>
          </View>
        </View>
        <View style={{ flex: 1, borderRadius: 12, borderWidth: 1, borderColor: theme.line, overflow: "hidden" }}>
          <ScrollView style={{ flex: 1 }}>
            {records.length === 0 ? (
              <View style={{ padding: 16 }}>
                <Text style={{ fontSize: 13, color: theme.mute }}>Nothing yet.</Text>
              </View>
            ) : (
              records.map((record, index) => {
                const row = activityRow(record);
                return (
                  <View
                    // biome-ignore lint/suspicious/noArrayIndexKey: lines have no id, and the list is redrawn whole.
                    key={index}
                    accessibilityLabel={`${row.time} ${row.what} ${row.detail} ${row.result}`}
                    style={{ flexDirection: "row", alignItems: "center", gap: 12, height: 32, paddingHorizontal: 12, borderBottomWidth: 1, borderColor: theme.line }}
                  >
                    <View style={{ width: 60 }}>
                      <Text style={{ fontSize: 12, color: theme.mute }}>{row.time}</Text>
                    </View>
                    <View style={{ width: 150 }}>
                      <Text numberOfLines={1} style={{ fontSize: 12, fontFamily: "monospace", color: theme.ink }}>
                        {row.what}
                      </Text>
                    </View>
                    <View style={{ flex: 1 }}>
                      <Text numberOfLines={1} style={{ fontSize: 12, color: theme.ink }}>
                        {row.detail}
                      </Text>
                    </View>
                    <Text style={{ fontSize: 12, fontWeight: "semibold", color: toneInk(row.tone, theme.dark, theme.mute) }}>{row.result}</Text>
                  </View>
                );
              })
            )}
          </ScrollView>
        </View>
        <View style={{ flexDirection: "row" }}>
          <View style={{ flex: 1 }} />
          <Button label="Done" onPress={onClose} />
        </View>
      </View>
    </View>
  );
}

function Switch({ on, label, onToggle }: { on: boolean; label: string; onToggle: () => void }): React.ReactElement {
  const theme = useTheme();
  return (
    <View
      accessibilityRole="switch"
      accessibilityLabel={label}
      onPress={onToggle}
      style={{ width: 40, height: 24, borderRadius: 12, backgroundColor: on ? theme.accent : SWITCH_OFF, flexShrink: 0 }}
    >
      <View style={{ position: "absolute", top: 3, left: on ? 19 : 3, width: 18, height: 18, borderRadius: 9, backgroundColor: "#FFFFFF" }} />
    </View>
  );
}

export function ConsentSheet({ ask, onAnswer }: { ask: Ask; onAnswer: (answer: Answer, scopes?: Scope[]) => void }): React.ReactElement {
  const theme = useTheme();
  const first = ask.scope === null;
  const listed: Scope[] = first ? ["read", "act", "devtools", "inspect"] : [ask.scope as Scope];
  const [on, setOn] = useState<Set<Scope>>(() => new Set(first ? DEFAULT_SCOPES : [ask.scope as Scope]));
  const title = first ? `${ask.name} wants to use Toasti` : `${ask.name} wants ${SCOPE_NAMES[ask.scope as Scope]}`;
  // The command line's callers (agents/caller.ts) come through the toasti command, not toasti mcp.
  const through = ask.identity.client.startsWith(CLI_CLIENT) ? "the toasti command" : "toasti mcp";
  const who = `${ask.identity.program ?? "A program Toasti couldn't name"} · ${through}, a local socket`;
  const lead = first
    ? "It connected over Toasti’s socket on this computer (no network port). Its tabs open in its own Space, and Stop is always one click. Allow lasts until you revoke it; Only this session ends when Toasti quits."
    : `A tool it called needs ${SCOPE_NAMES[ask.scope as Scope]}, a scope of its own that starts off. Allowed, it stays on: no question per call.`;
  const scopes = () => [...on];
  return (
    // A trap: as it appears it takes the keyboard from the page (mirin's `focusTrap`).
    <View focusTrap style={{ position: "absolute", top: 0, left: 0, right: 0, bottom: 0, alignItems: "center" }}>
      <View style={{ position: "absolute", top: 0, left: 0, right: 0, bottom: 0, backgroundColor: theme.scrim }} />
      <View
        accessibilityRole="dialog"
        accessibilityLabel={title}
        style={{
          width: 500,
          // Hung from the window's top edge: its top corners are above it.
          marginTop: -16,
          paddingHorizontal: 24,
          paddingTop: 32,
          paddingBottom: 16,
          gap: 12,
          borderRadius: 16,
          backgroundColor: theme.panel,
          borderWidth: 1,
          borderColor: theme.line,
          shadow: "xl",
        }}
      >
        <View style={{ flexDirection: "row", alignItems: "center", gap: 12 }}>
          <Letter name={ask.name} size={40} />
          <View style={{ flex: 1, gap: 4 }}>
            <Text style={{ fontSize: 16, fontWeight: "semibold", color: theme.ink }}>{title}</Text>
            <Text style={{ fontSize: 12, color: theme.mute }}>{who}</Text>
          </View>
        </View>
        <Text style={{ fontSize: 13, color: theme.ink, lineHeight: 19 }}>{lead}</Text>
        <View style={{ padding: 4, gap: 4, borderRadius: 12, borderWidth: 1, borderColor: theme.line }}>
          {listed.map((scope) => (
            <View key={scope} style={{ flexDirection: "row", alignItems: "center", gap: 8, minHeight: 44, paddingHorizontal: 8 }}>
              <View style={{ flex: 1, gap: 2 }}>
                <Text style={{ fontSize: 13, fontWeight: "semibold", color: theme.ink }}>{SCOPE_NAMES[scope]}</Text>
                <Text style={{ fontSize: 12, color: theme.mute }}>{SCOPE_NOTES[scope]}</Text>
              </View>
              {first ? (
                <Switch
                  on={on.has(scope)}
                  label={SCOPE_NAMES[scope]}
                  onToggle={() =>
                    setOn((now) => {
                      const next = new Set(now);
                      if (next.has(scope)) next.delete(scope);
                      else next.add(scope);
                      return next;
                    })
                  }
                />
              ) : null}
            </View>
          ))}
        </View>
        <View style={{ paddingHorizontal: 12, paddingVertical: 8, borderRadius: 12, backgroundColor: theme.field }}>
          <Text style={{ fontSize: 12, color: theme.ink, lineHeight: 17 }}>
            Never shared with agents: passwords, codes and cards. Password fields can't be filled by an agent.
          </Text>
        </View>
        <View style={{ flexDirection: "row", gap: 8 }}>
          <Button label="Don’t allow" onPress={() => onAnswer("deny")} />
          <View style={{ flex: 1 }} />
          <Button label="Only this session" onPress={() => onAnswer("session", scopes())} />
          <Button label={first ? "Allow" : `Allow ${SCOPE_NAMES[ask.scope as Scope]}`} onPress={() => onAnswer("allow", scopes())} fill={theme.accent} ink="#FFFFFF" />
        </View>
      </View>
    </View>
  );
}
