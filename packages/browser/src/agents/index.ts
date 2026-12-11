/**
 * Agents in Toasti (docs/agents.md): on Chrome's DevTools pipe, the tabs
 * (browser.ts), the hub (consent, Stop, the log: server.ts) and the agents
 * socket `toasti mcp` joins.
 */
import { CdpBrowser } from "./browser.ts";
import { type CdpPipe, connectPipe } from "./cdp.ts";
import { type Asker, Grants } from "./consent.ts";
import { activityLogPath, agentsSocketPath, grantsPath } from "./paths.ts";
import { AgentHub, serveAgents } from "./server.ts";
import type { SpaceInfo } from "./tools.ts";

export interface Agents {
  hub: AgentHub;
  browser: CdpBrowser;
  stop(): void;
}

export async function startAgents(
  pipe: CdpPipe,
  options: { socket?: string; grants?: string | null; log?: string | null; asker?: Asker; spaces?: () => SpaceInfo[] } = {},
): Promise<Agents> {
  const client = connectPipe(pipe);
  const browser = new CdpBrowser(client);
  await browser.start();
  const hub = new AgentHub({
    browser,
    grants: new Grants(options.grants === undefined ? grantsPath() : options.grants),
    logPath: options.log === undefined ? activityLogPath() : options.log,
    asker: options.asker,
    spaces: options.spaces,
  });
  const served = await serveAgents(hub, options.socket ?? agentsSocketPath());
  return {
    hub,
    browser,
    stop() {
      served?.stop();
      client.close("Toasti stopped");
    },
  };
}
