import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { chromiumVersion } from "../src/chromium-version.ts";
import { checkNativeEngine, checkWinPerf } from "../windows/build-perf.ts";

const gn = readFileSync(resolve(import.meta.dir, "../../../chromium/args/win-perf.gn"), "utf8");
const version = chromiumVersion();

test("the pinned WinPerf build is accepted with Windows line endings", () => {
  expect(() => checkWinPerf(gn.replace(/\r?\n/g, "\r\n"), version, version)).not.toThrow();
});

test("an unoptimized, incompatible or incomplete engine cannot replace Perf", () => {
  for (const flag of [
    'target_cpu = "arm64"', "is_official_build = false", "is_debug = true",
    "is_component_build = true", "chrome_pgo_phase = 0", "use_thin_lto = false",
  ]) {
    expect(() => checkWinPerf(gn + "\n" + flag, version, version)).toThrow(flag.split(" ")[0]);
  }
  expect(() => checkWinPerf("", version, version)).toThrow();
  expect(() => checkWinPerf(gn, "0.0.0.0", version)).toThrow(version);
});

test("a matching stock DLL is rejected and split native markers are recognized", async () => {
  async function* chunks(text: string) {
    for (let i = 0; i < text.length; i += 5) yield Buffer.from(text.slice(i, i + 5));
  }
  await expect(checkNativeEngine(chunks("chrome.dll"))).rejects.toThrow("prepare-engine");
  await checkNativeEngine(chunks("prefix toasti-native-frames suffix"));
});
