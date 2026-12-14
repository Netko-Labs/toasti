import { Database } from "bun:sqlite";
import { expect, test } from "bun:test";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { startMacEngine } from "../src/bridge/mac-engine.ts";

const chrome = process.env.TOASTI_TEST_CHROMIUM;
const legacy = process.env.TOASTI_TEST_LEGACY_CHROMIUM;
const signed = process.env.TOASTI_TEST_PREVIOUS_SIGNED;
const native = process.platform === "darwin" && !["jpeg", "iosurface"].includes(process.env.TOASTI_MAC_TRANSPORT ?? "");

function signature(binary: string) {
  const details = Bun.spawnSync(["/usr/bin/codesign", "-d", "--verbose=4", "-r-", binary]);
  expect(details.exitCode).toBe(0);
  const text = details.stdout.toString() + "\n" + details.stderr.toString();
  expect(text).toContain("Identifier=dev.netko.toasti.chromium");
  const requirement = text.match(/^designated => (.+)$/m)?.[1];
  const hash = text.match(/^CDHash=([a-f0-9]+)$/m)?.[1];
  expect(requirement).toBeTruthy();
  expect(hash).toBeTruthy();
  return { requirement, hash };
}

// Only the explicit signed-upgrade test uses the real Toasti Keychain item.
// Every test creates its own profile, site and persistent test cookie.
async function roundTrip(first: string, second: string, mode: "mock" | "legacy" | "signed") {
  const profile = mkdtempSync("/tmp/toasti-storage-");
  const site = Bun.serve({
    hostname: "127.0.0.1", port: 0,
    fetch(request) {
      const path = new URL(request.url).pathname;
      const headers = new Headers({ "Content-Type": "text/html", "Cache-Control": "no-store" });
      const present = request.headers.get("cookie")?.split("; ").includes("toasti_check=present");
      if (path === "/write" || path === "/renew") {
        headers.append("Set-Cookie", "toasti_check=present; HttpOnly; Max-Age=600; SameSite=Strict; Path=/");
      }
      return new Response(`<title>${path === "/write" || present ? "success" : "missing"}</title>`, { headers });
    },
  });
  async function launch(binary: string, page: string) {
    const engine = startMacEngine({
      chrome: binary, profile, url: new URL(page, site.url).href,
      extraFlags: mode === "signed" ? [] : ["--use-mock-keychain"],
    });
    try {
      let title = "";
      engine.onTabs((tabs) => { title = tabs.find((tab) => tab.active)?.title ?? ""; });
      const deadline = Date.now() + 10000;
      while (title !== "success" && title !== "missing" && Date.now() < deadline) await Bun.sleep(25);
      expect(title).toBe("success");
    } finally {
      await engine.stop();
    }
  }
  function checkStorage(tag: string) {
    const files = ["Cookies", "Network/Cookies"].map((file) => join(profile, "Default", file));
    const database = new Database(files.find(existsSync)!, { readonly: true });
    try {
      const row = database.query(`SELECT length(value) AS plaintext, CAST(substr(encrypted_value, 1, 3) AS TEXT) AS tag
        FROM cookies WHERE name='toasti_check'`).get();
      expect(row).toEqual({ plaintext: 0, tag });
    } finally {
      database.close();
    }
  }
  try {
    await launch(first, "write");
    checkStorage(mode === "legacy" ? "v11" : "t11");
    await launch(second, "renew");
    checkStorage("t11");
    await launch(second, "read");
    const state = JSON.parse(readFileSync(join(profile, "Local State"), "utf8"));
    expect(state.toasti?.created_with_own_keychain === true).toBe(mode !== "legacy");
  } finally {
    site.stop(true);
    rmSync(profile, { recursive: true, force: true });
  }
}

test.skipIf(!native || !chrome)("a fresh Toasti profile keeps encrypted cookies across restarts",
  () => roundTrip(chrome!, chrome!, "mock"), 45000);
test.skipIf(!native || !chrome || !legacy)("a pre-upgrade profile reads old cookies and renews under Toasti's key",
  () => roundTrip(legacy!, chrome!, "legacy"), 45000);
test.skipIf(!native || !chrome || !signed)("two signed builds share the real Toasti Keychain item", async () => {
  const previous = signature(signed!);
  const current = signature(chrome!);
  expect(previous.requirement === current.requirement).toBe(true);
  expect(previous.hash).not.toBe(current.hash);
  await roundTrip(signed!, chrome!, "signed");
}, 45000);
