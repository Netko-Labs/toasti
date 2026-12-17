import { afterEach, describe, expect, test } from "bun:test";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { compile, METHODS, nextRef, scriptApi, StepError } from "../src/agents/cli-script.ts";
import { type CliIo, main, type Request, SCRIPT_HELP } from "../src/agents/cli.ts";
import { Asker, Grants } from "../src/agents/consent.ts";
import { AgentHub, serveAgents } from "../src/agents/server.ts";
import { TOOLS, type ToolResult } from "../src/agents/tools.ts";

/** A Toasti that answers tool calls from `answer`, noting each. */
function fake(answer: (name: string, args: Record<string, unknown>) => ToolResult) {
  const calls: [string, Record<string, unknown>][] = [];
  const request: Request = async (method, params) => {
    if (method !== "tools/call") return { result: {} };
    const name = String(params.name);
    const args = params.arguments as Record<string, unknown>;
    calls.push([name, args]);
    return { result: answer(name, args) };
  };
  return { calls, request };
}
const ok = (data: Record<string, unknown>, text = "done"): ToolResult => ({ content: [{ type: "text", text }], structuredContent: data });
const refused = (code: string, text: string): ToolResult => ({ content: [{ type: "text", text }], isError: true, structuredContent: { error: { code, message: text } } });
const io = { save() {} };

describe("toasti script", () => {
  test("every tool is a method, and the help names each", () => {
    const tools = new Set(Object.values(METHODS).map((method) => method.tool));
    expect(TOOLS.map((tool) => tool.name).filter((name) => !tools.has(name))).toEqual([]);
    for (const name of Object.keys(METHODS)) expect(SCRIPT_HELP).toContain(name);
  });

  test("steps run in order, even unawaited, and the first failure stops the rest", async () => {
    const { calls, request } = fake((name, args) => (name === "click_element" && args.ref === 9 ? refused("no_element", "No element [9]") : ok({ tabs: [] })));
    const toasti = scriptApi(request, io) as Record<string, (...args: unknown[]) => Promise<unknown>>;
    const first = toasti.tabs?.();
    const second = toasti.click?.(9);
    const third = toasti.tabs?.();
    expect(await first).toEqual([]);
    const error = await second?.catch((e: unknown) => e);
    expect(error).toBeInstanceOf(StepError);
    expect(error).toMatchObject({ code: "no_element", step: 2, tool: "click_element" });
    await third;
    expect(calls.map(([name]) => name)).toEqual(["list_tabs", "click_element", "list_tabs"]);
  });

  test("withTab opens a tab of its own in the background, its calls default to it, and it is always closed", async () => {
    const { calls, request } = fake((name) => (name === "new_tab" ? ok({ tab: "t7" }) : name === "read_page" ? ok({ tab: "t7", text: "a", cursor: null }) : ok({})));
    const toasti = scriptApi(request, io) as { withTab(url: string, fn: (page: Record<string, (...a: unknown[]) => Promise<unknown>>) => Promise<unknown>): Promise<unknown> };
    const thrown = await toasti
      .withTab("localhost:3000", async (page) => {
        await page.read?.();
        await page.eval?.(() => document.title);
        throw new Error("the script's own");
      })
      .catch((e: Error) => e.message);
    expect(thrown).toBe("the script's own");
    expect(calls).toEqual([
      ["new_tab", { url: "http://localhost:3000" }],
      ["read_page", { max_chars: 100_000, tab: "t7" }],
      ["evaluate_script", { tab: "t7", function: "() => document.title" }],
      ["close_tab", { tab: "t7" }],
    ]);
  });

  test("pages: each page, then its Next, until there is none, the page stops changing or max", async () => {
    const texts = ['p1 [4] link "Next" → /2', 'p2 [8] button "next" → /3', "p3, the last"];
    let at = 0;
    const { calls, request } = fake((name) => {
      if (name === "click_element") at++;
      return ok({ text: texts[at], cursor: null, url: `/${at + 1}` });
    });
    const toasti = scriptApi(request, io) as { pages(o?: object): AsyncGenerator<{ url: string }> };
    const seen: string[] = [];
    for await (const page of toasti.pages()) seen.push(page.url);
    expect(seen).toEqual(["/1", "/2", "/3"]);
    expect(calls.filter(([name]) => name === "click_element").map(([, args]) => args.ref)).toEqual([4, 8]);
    at = 0;
    seen.length = 0;
    for await (const page of toasti.pages({ max: 2 })) seen.push(page.url);
    expect(seen).toEqual(["/1", "/2"]);
    expect(nextRef('[3] link "Older posts"', /older/i)).toBe(3);
    expect(nextRef('[3] textbox "Next"', "Next")).toBeNull();
  });

  test("a wait that runs out is a failure; a syntax error is said before anything runs", async () => {
    const { request } = fake(() => ok({ met: false }));
    const toasti = scriptApi(request, io) as Record<string, (...args: unknown[]) => Promise<unknown>>;
    expect(await toasti.wait?.("rye").catch((e: StepError) => e.code)).toBe("timeout");
    expect(typeof compile("await toasti.tabs(")).toBe("string");
    expect(typeof compile("await toasti.tabs()")).toBe("function");
  });
});

describe("toasti script and a running Toasti", () => {
  const stops: (() => void)[] = [];
  afterEach(() => {
    for (const stop of stops.splice(0)) stop();
  });

  test("one connection, the steps in order, exit 1 at the first failure with its step and code", async () => {
    const dir = mkdtempSync(join(tmpdir(), "toasti-script-"));
    const path = join(dir, "run", "agents.sock");
    const hub = new AgentHub({ browser: null, grants: new Grants(null), logPath: null, asker: new Asker(50) });
    const server = await serveAgents(hub, path, { caller: () => ({ kind: "person", program: "/bin/zsh" }) });
    stops.push(() => server?.stop());
    let connections = 0;
    const connected = hub.connected.bind(hub);
    hub.connected = (identity, client, delta) => {
      if (delta === 1) connections++;
      connected(identity, client, delta);
    };
    const calls: string[] = [];
    hub.call = async (_identity, _client, name, args) => {
      calls.push(`${name} ${JSON.stringify(args)}`);
      return name === "click_element" ? refused("no_element", "No element [9] was read in t1; read_page first.") : ok({ tabs: [{ id: "t1" }] });
    };
    const said = { out: "", err: "" };
    const cli: CliIo = { out: (t) => void (said.out += t), err: (t) => void (said.err += t), save() {} };
    const file = join(dir, "steps.js");
    writeFileSync(file, 'const tabs = await toasti.tabs();\nconsole.log(tabs[0].id);\nawait toasti.click(9);\nawait toasti.tabs();');
    expect(await main(["script", file, "--json"], cli, path)).toBe(1);
    expect(JSON.parse(said.err)).toEqual({ error: { code: "no_element", message: "step 2 (click_element): No element [9] was read in t1; read_page first." } });
    expect(calls).toEqual(["list_tabs {}", 'click_element {"ref":9}']);
    expect(connections).toBe(1);
    said.err = "";
    expect(await main(["script", "-"], cli, path, async () => "await toasti.tabs(")).toBe(2);
    expect(said.err).toContain("doesn't parse");
  });
});
