import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { chromiumVersion } from "../src/chromium-version.ts";
import { checkWinPerf } from "../windows/build-perf.ts";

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
