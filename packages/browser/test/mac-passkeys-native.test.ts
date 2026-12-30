/**
 * Passkeys on the Mac, in a Chromium with Toasti's pipe: the shell is shown each step Chrome's own
 * dialog would, and its answers make a passkey, choose one to sign in with, or call it off. The
 * security key is Chromium's virtual one, over its debugging port.
 */
import { expect, test } from "bun:test";
import { mkdtempSync, readFileSync, realpathSync, rmSync } from "node:fs";
import { join } from "node:path";
import { startMacEngine } from "../src/bridge/mac-engine.ts";
import type { Answer, EngineTab } from "../src/bridge/protocol.ts";
import type { PasskeyRequest } from "../src/state/passkeys.ts";
import { hasEngine, until } from "./native-library.ts";
import { connectPage } from "./native-page.ts";

const chrome = process.env.TOASTI_TEST_CHROMIUM ?? "";

const PAGE = `<!doctype html><title>ready</title><script>
const bytes = (text) => new TextEncoder().encode(text);
const said = (kind) => (value) => { document.title = kind + ": " + value; };
const run = (kind, request) => request.then(said(kind), (error) => said(kind)(error.name));
function make(name) {
  run("made", navigator.credentials.create({ publicKey: {
    challenge: bytes("challenge"), rp: { name: "Crumbs" }, user: { id: bytes(name), name, displayName: name },
    pubKeyCredParams: [{ type: "public-key", alg: -7 }], authenticatorSelection: { residentKey: "required" },
  } }).then(() => name));
}
function use() {
  run("used", navigator.credentials.get({ publicKey: { challenge: bytes("challenge") } })
    .then((credential) => new TextDecoder().decode(credential.response.userHandle)));
}
</script>`;

/** The page's own debugging session, for what no pipe message does: a virtual security key. */
async function connectDebugger(profile: string, url: string) {
  const port = await until(() => {
    try {
      return readFileSync(join(profile, "DevToolsActivePort"), "utf8").split("\n")[0];
    } catch {
      return undefined;
    }
  }, "the debugging port");
  const targets = (await (await fetch(`http://127.0.0.1:${port}/json`)).json()) as { url: string; webSocketDebuggerUrl: string }[];
  const target = targets.find((each) => each.url === url);
  if (!target) throw new Error("the page has no debugging target");
  const socket = new WebSocket(target.webSocketDebuggerUrl);
  const opened = Promise.withResolvers<unknown>();
  socket.onopen = opened.resolve;
  socket.onerror = opened.reject;
  await opened.promise;
  const waiting = new Map<number, (result: Record<string, unknown>) => void>();
  socket.onmessage = ({ data }) => {
    const { id, result, error } = JSON.parse(String(data)) as { id?: number; result?: Record<string, unknown>; error?: unknown };
    if (error) console.error("debugger:", error);
    if (id !== undefined) waiting.get(id)?.(result ?? {});
  };
  let next = 0;
  return {
    send(method: string, params: object = {}): Promise<Record<string, unknown>> {
      const answer = Promise.withResolvers<Record<string, unknown>>();
      waiting.set(++next, answer.resolve);
      socket.send(JSON.stringify({ id: next, method, params }));
      return answer.promise;
    },
    close: () => socket.close(),
  };
}

test.skipIf(!hasEngine)("a passkey is made, chosen and called off in the shell's sheet", async () => {
  const profile = realpathSync(mkdtempSync("/tmp/toasti-passkeys-"));
  const server = Bun.serve({ port: 0, fetch: () => new Response(PAGE, { headers: { "content-type": "text/html" } }) });
  const url = `http://localhost:${server.port}/`;
  const engine = startMacEngine({ chrome, profile, url, extraFlags: ["--use-mock-keychain", "--remote-debugging-port=0"] });
  let tabs: EngineTab[] = [];
  let sheet: PasskeyRequest | undefined;
  engine.onTabs((next) => { tabs = next; });
  engine.onRequest((message) => {
    if (message.type === "passkey") sheet = message;
    if (message.type === "dismiss" && message.id === sheet?.id) sheet = undefined;
  });
  const title = (text: string) => until(() => tabs.some((tab) => tab.title === text), text);
  const page = await connectPage(engine.pageSocket);
  try {
    await title("ready");
    await page.presented();
    const debug = await connectDebugger(profile, url);
    const call = (expression: string) => debug.send("Runtime.evaluate", { expression, userGesture: true });
    const answer = (rest: Omit<Answer, "id">) => engine.send({ type: "answer", id: sheet?.id ?? 0, ...rest });
    await debug.send("WebAuthn.enable", { enableUI: true });
    const { authenticatorId } = await debug.send("WebAuthn.addVirtualAuthenticator", {
      options: { protocol: "ctap2", transport: "usb", hasResidentKey: true, hasUserVerification: true, isUserVerified: true, automaticPresenceSimulation: false },
    });
    const touch = (enabled: boolean) => debug.send("WebAuthn.setAutomaticPresenceSimulation", { authenticatorId, enabled });

    await call('make("ana")');
    expect(await until(() => sheet, "the sheet")).toMatchObject({ tab: tabs[0]?.id, cancel: "Cancel" });
    answer({});
    await title("made: NotAllowedError");
    expect(sheet).toBeUndefined();

    // The key is touched as soon as it is asked for.
    await touch(true);
    for (const name of ["ana", "ben"]) {
      await call(`make("${name}")`);
      await title(`made: ${name}`);
    }
    await call("use()");
    const accounts = await until(() => (sheet?.choices.length === 2 ? sheet : undefined), "its accounts");
    expect(accounts.choices.map(({ name }) => name).sort()).toEqual(["ana", "ben"]);
    const ben = accounts.choices.find(({ name }) => name === "ben");
    // An answer to a step that has passed does nothing.
    answer({ step: accounts.step - 1, pick: ben?.index === 0 ? 1 : 0 });
    answer({ step: accounts.step, pick: ben?.index });
    await title("used: ben");
    expect(sheet).toBeUndefined();
    debug.close();
  } finally {
    page.end();
    await engine.stop();
    server.stop(true);
    rmSync(profile, { recursive: true, force: true });
  }
}, 60000);
