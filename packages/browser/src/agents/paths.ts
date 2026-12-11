/**
 * Where agents find Toasti, and where Toasti keeps what agents did and may
 * do. The socket is per user and never on the network (decision 10):
 * `$XDG_RUNTIME_DIR/toasti/agents.sock` on Linux, `$TMPDIR/toasti/agents.sock`
 * elsewhere; its folder is 0700 and the socket 0600. `TOASTI_AGENTS_SOCKET`
 * names another (tests, a second Toasti).
 */
import { homedir, tmpdir, userInfo } from "node:os";
import { dirname, join } from "node:path";
import { settingsPath } from "../settings.ts";

type Env = Record<string, string | undefined>;

export function agentsSocketPath(env: Env = process.env, os: string = process.platform): string {
  if (env.TOASTI_AGENTS_SOCKET) return env.TOASTI_AGENTS_SOCKET;
  if (os === "linux" && env.XDG_RUNTIME_DIR?.startsWith("/")) return join(env.XDG_RUNTIME_DIR, "toasti", "agents.sock");
  const temporary = env.TMPDIR ?? tmpdir();
  return os === "linux" ? join(temporary, `toasti-${userInfo().uid}`, "agents.sock") : join(temporary, "toasti", "agents.sock");
}

/** The agents' grants: `agents.json` beside the settings file (`TOASTI_AGENT_GRANTS` names another). */
export function grantsPath(env: Env = process.env): string {
  return env.TOASTI_AGENT_GRANTS ?? join(dirname(settingsPath(env)), "agents.json");
}

/** The activity log, JSON lines: `$XDG_STATE_HOME/toasti/agent-activity.jsonl` (`~/.local/state` without it). */
export function activityLogPath(env: Env = process.env, home: string = homedir()): string {
  if (env.TOASTI_AGENT_LOG) return env.TOASTI_AGENT_LOG;
  const state = env.XDG_STATE_HOME?.startsWith("/") ? env.XDG_STATE_HOME : join(home, ".local", "state");
  return join(state, "toasti", "agent-activity.jsonl");
}
