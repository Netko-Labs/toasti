import { afterAll, expect, test } from "bun:test";
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pageScript } from "../src/agents/script.ts";

const dir = mkdtempSync(join(tmpdir(), "toasti-compile-"));
afterAll(() => rmSync(dir, { recursive: true, force: true }));

const host = join(dir, "host");
writeFileSync(host, "#!/bin/sh\n", { mode: 0o755 });

function compile(): string {
  const run = Bun.spawnSync([join(import.meta.dir, "../../../scripts/compile-shell")], {
    env: { ...process.env, BUN: process.execPath, MIRIN_METAL_HOST: host, XDG_CACHE_HOME: dir },
  });
  if (!run.success) throw new Error(run.stderr.toString());
  return run.stdout.toString().trim();
}

test.if(process.platform === "linux")("the compiled shell is kept until something it is made of changes", async () => {
  const app = compile();
  const resources = join(app, "../../Resources");
  expect(existsSync(app)).toBe(true);
  expect(readFileSync(join(resources, "page.js"), "utf8")).toBe(await pageScript());
  expect(existsSync(join(resources, "assets/fonts/BricolageGrotesque.ttf"))).toBe(true);
  expect(compile()).toBe(app);
  utimesSync(host, 1, 1);
  expect(compile()).not.toBe(app);
}, 60_000);

test.if(process.platform === "linux")("a compiled program finds the page script beside it, with no sources", async () => {
  const probe = join(dir, "probe");
  mkdirSync(join(probe, "app"), { recursive: true });
  symlinkSync(join(compile(), "../../Resources"), join(probe, "Resources"));
  const entry = join(dir, "entry.ts");
  const script = join(import.meta.dir, "../src/agents/script.ts");
  writeFileSync(entry, `import { pageScript } from ${JSON.stringify(script)}; process.stdout.write(await pageScript());`);
  const outfile = join(probe, "app/app");
  // The define is mirin's own (mirin-metal build).
  const built = await Bun.build({
    target: "bun", entrypoints: [entry], compile: { outfile }, define: { "process.env.MIRIN_METAL_PACKAGED": '"1"' },
  });
  expect(built.success).toBe(true);
  expect(Bun.spawnSync([outfile], { cwd: "/" }).stdout.toString()).toBe(await pageScript());
}, 60_000);

test.if(process.platform === "linux")("an old build goes, unless it still runs", async () => {
  const builds = join(compile(), "../../..");
  const [used, unused] = ["used", "unused"].map((name) => join(builds, name)) as [string, string];
  for (const old of [used, unused]) {
    mkdirSync(join(old, "app"), { recursive: true });
    copyFileSync(Bun.which("sleep") ?? "/usr/bin/sleep", join(old, "app/app"));
    utimesSync(old, 1, 1);
  }
  const running = Bun.spawn([join(used, "app/app"), "60"], { argv0: "sleep" });
  try {
    utimesSync(host, 2, 2);
    compile();
    expect(existsSync(used)).toBe(true);
    expect(existsSync(unused)).toBe(false);
  } finally {
    running.kill();
    await running.exited;
  }
}, 60_000);
