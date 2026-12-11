/**
 * Agents in Toasti (docs/agents.md): on Chrome's DevTools pipe, the tabs
 * (browser.ts), the hub (consent, Stop, the log: server.ts) and the agents
 * socket `toasti mcp` joins. Made at once, so the window never waits on
 * Chrome; each Chrome (a restart after a crash too) brings a new pipe.
 */
import { CdpBrowser } from "./browser.ts";
import { type CdpPipe, connectPipe } from "./cdp.ts";
import { type Asker, Grants } from "./consent.ts";
import { activityLogPath, agentsSocketPath, grantsPath } from "./paths.ts";
import { AgentHub, serveAgents } from "./server.ts";
import type { SpaceInfo } from "./tools.ts";

export interface Agents {
  hub: AgentHub;
  /** The socket is served (or Toasti gave up serving it: another Toasti has it). */
  ready: Promise<void>;
  stop(): void;
}

export interface AgentsOptions {
  socket?: string;
  grants?: string | null;
  log?: string | null;
  asker?: Asker;
  spaces?: () => SpaceInfo[];
}

/** Agents on the pipes `onCdp` gives (one per Chrome). */
export function startAgents(onCdp: (listener: (pipe: CdpPipe) => void) => () => void, options: AgentsOptions = {}): Agents {
  const hub = new AgentHub({
    browser: null,
    grants: new Grants(options.grants === undefined ? grantsPath() : options.grants),
    logPath: options.log === undefined ? activityLogPath() : options.log,
    asker: options.asker,
    spaces: options.spaces,
  });
  const closers: (() => void)[] = [];
  closers.push(
    onCdp((pipe) => {
      const client = connectPipe(pipe);
      const browser = new CdpBrowser(client);
      closers.push(() => client.close("Toasti stopped"));
      browser.start().then(
        () => {
          hub.browser = browser;
        },
        (error: unknown) => console.error(`toasti: agents can't use Chrome's DevTools pipe: ${error instanceof Error ? error.message : error}`),
      );
      client.closed.then(() => {
        if (hub.browser === browser) hub.browser = null;
      });
    }),
  );
  let served: { stop(): void } | null = null;
  let stopped = false;
  const ready = serveAgents(hub, options.socket ?? agentsSocketPath()).then((server) => {
    served = server;
    if (stopped) server?.stop();
  });
  return {
    hub,
    ready,
    stop() {
      stopped = true;
      served?.stop();
      for (const close of closers) close();
    },
  };
}
