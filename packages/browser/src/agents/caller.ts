/**
 * Who runs `toasti <command>` (docs/agents.md, "The command line"): a person
 * at a terminal, or an agent (Claude Code, Codex…) or another program running
 * it for them. Toasti reads it on its own side, from the process tree, as
 * `peerProgram` (server.ts) does for `toasti mcp`; it trusts nothing the
 * command line says but its pid and its parent's.
 *
 * From the command line's parent it walks up past shells and wrappers
 * (`sh -c`, `env`, `timeout`…). The nearest known agent above it is that
 * agent; with none, a command line in the foreground of a terminal is the
 * person's; anything else (a script with no terminal, a cron job) is an agent
 * named after the first program above the shells.
 *
 * Linux reads `/proc`; macOS and the BSDs ask `ps`. Windows has no walk yet:
 * its caller is "a program Toasti couldn't name", an agent, so nothing a
 * program runs there reaches the person's page by default.
 *
 * This is the person's consent, not a sandbox: a program of the same user can
 * leave its tree (double-fork, a terminal of its own) and be taken for the
 * person.
 */
import { readFileSync, readlinkSync } from "node:fs";
import { basename } from "node:path";

export interface ProcessInfo {
  pid: number;
  ppid: number;
  /** The executable's path, when it can be read. */
  exe: string | null;
  argv: string[];
  /** In the foreground of a terminal: a person typing, or their script. */
  foreground: boolean;
}

/** A process by its pid; null when it can't be read (gone, another user's). */
export type ProcessReader = (pid: number) => ProcessInfo | null;

export type Caller =
  /** A person at a terminal: today's identity, the program that ran the command (their shell). */
  | { kind: "person"; program: string | null }
  /** An agent or another program: its own name, grant, Space and tabs. */
  | { kind: "agent"; id: string; name: string; program: string | null };

/** The agents Toasti knows by name, matched on their executable, argv[0] and (for node, bun, python…) the script. */
export const KNOWN_AGENTS: { id: string; name: string; match: RegExp }[] = [
  { id: "claude-code", name: "Claude Code", match: /(^|\/)claude(\.exe)?$|\/claude\/versions\/|@anthropic-ai\/claude-code/ },
  { id: "codex", name: "Codex", match: /(^|\/)codex(-[\w.-]+)?(\.exe)?$|@openai\/codex/ },
  { id: "opencode", name: "opencode", match: /(^|\/)opencode(-[\w.-]+)?(\.exe)?$|\/opencode-ai\// },
  { id: "cursor", name: "Cursor", match: /(^|\/)cursor-agent(\.exe)?$|\/cursor-agent\// },
  { id: "gemini", name: "Gemini", match: /(^|\/)gemini(\.exe)?$|@google\/gemini-cli/ },
];

/** Programs that only run another: walked past. */
const PASS_THROUGH = new Set([
  "sh", "bash", "zsh", "dash", "fish", "ksh", "mksh", "pdksh", "ash", "tcsh", "csh", "nu", "elvish", "busybox",
  "env", "timeout", "nice", "nohup", "stdbuf", "flock", "time", "xargs", "setsid", "ionice", "chrt", "taskset",
]);

/** How far up it looks: past this, the tree is a desktop's or a terminal's, not the caller's. */
const MAX_DEPTH = 32;

const name = (path: string | null | undefined): string => basename(path ?? "").replace(/\.exe$/i, "").replace(/^-/, "");

function knownAgent(process: ProcessInfo): (typeof KNOWN_AGENTS)[number] | null {
  // A script runner's script is argv[1]; past it are the script's own arguments, which say nothing.
  const said = [process.exe, process.argv[0], process.argv[1]].filter((part): part is string => typeof part === "string" && part !== "");
  return KNOWN_AGENTS.find((agent) => said.some((part) => agent.match.test(part))) ?? null;
}

const passesThrough = (process: ProcessInfo): boolean => PASS_THROUGH.has(name(process.exe)) || PASS_THROUGH.has(name(process.argv[0]));

/** The path a person would know the program by: an absolute argv[0] (stable across updates, unlike a versioned executable), else the executable. */
function pathOf(process: ProcessInfo): string | null {
  const first = process.argv[0];
  return first?.startsWith("/") ? first : process.exe;
}

/** "python3.12" as "Python3.12": an unknown program's name, as the consent sheet shows it. */
const shown = (program: string): string => program.charAt(0).toUpperCase() + program.slice(1);

/**
 * Who started the command line, from its hello's `pid` and `ppid`: only when
 * `pid`'s parent really is `ppid` (as `peerProgram` checks), else an unnamed
 * program.
 */
export function findCaller(hello: { pid?: unknown; ppid?: unknown }, read: ProcessReader = processReader()): Caller {
  const unnamed: Caller = { kind: "agent", id: "unknown", name: "A program Toasti couldn't name", program: null };
  const { pid, ppid } = hello;
  if (typeof pid !== "number" || typeof ppid !== "number") return unnamed;
  const self = read(pid);
  if (!self || self.ppid !== ppid) return unnamed;
  const parent = read(ppid);
  if (!parent) return unnamed;
  let first: ProcessInfo | null = null;
  let at: ProcessInfo | null = parent;
  for (let depth = 0; at && depth < MAX_DEPTH; depth++) {
    const agent = knownAgent(at);
    if (agent) return { kind: "agent", id: agent.id, name: agent.name, program: pathOf(at) };
    if (!first && !passesThrough(at)) first = at;
    if (at.ppid <= 1 || at.ppid === at.pid) break;
    at = read(at.ppid);
  }
  if (self.foreground) return { kind: "person", program: parent.exe };
  const program = first ?? parent;
  const id = name(program.argv[0]) || name(program.exe) || "program";
  return { kind: "agent", id, name: shown(id), program: pathOf(program) };
}

/** Linux: `/proc/<pid>/{stat,exe,cmdline}`. In the foreground: it has a terminal and its group is the terminal's. */
export function procProcess(pid: number, root = "/proc"): ProcessInfo | null {
  try {
    const stat = readFileSync(`${root}/${pid}/stat`, "utf8");
    // The command's name may hold spaces and brackets: the fields start after its last ")".
    const fields = stat.slice(stat.lastIndexOf(")") + 2).split(" ");
    const [, ppid, pgrp, , tty, tpgid] = fields.map(Number);
    let exe: string | null = null;
    try {
      exe = readlinkSync(`${root}/${pid}/exe`);
    } catch {}
    const argv = readFileSync(`${root}/${pid}/cmdline`, "utf8").split("\0").filter(Boolean);
    return { pid, ppid: ppid ?? 0, exe, argv, foreground: tty !== 0 && tpgid !== -1 && tpgid === pgrp };
  } catch {
    return null;
  }
}

/** macOS and the BSDs: `ps` (its stat has a + in a terminal's foreground group). argv comes back joined, split at spaces. */
export function psProcess(pid: number): ProcessInfo | null {
  try {
    const ps = (field: string): string =>
      new TextDecoder().decode(Bun.spawnSync(["ps", "-o", `${field}=`, "-p", String(pid)], { stdout: "pipe", stderr: "ignore" }).stdout).trim();
    const [ppid, stat = ""] = ps("ppid,stat").split(/\s+/);
    if (!ppid) return null;
    const exe = ps("comm") || null;
    const argv = ps("args").split(/\s+/).filter(Boolean);
    return { pid, ppid: Number(ppid), exe, argv, foreground: stat.includes("+") };
  } catch {
    return null;
  }
}

/** This platform's reader; Windows' reads nothing yet. */
export function processReader(os: string = process.platform): ProcessReader {
  if (os === "linux") return (pid) => procProcess(pid);
  if (os === "win32") return () => null;
  return psProcess;
}
