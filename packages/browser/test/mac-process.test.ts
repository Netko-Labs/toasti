/** Toasti's main process, as macOS lists it: in a small app of its own, since only a bundle has a place. */
import { expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { registerMainProcess } from "../src/mac-process.ts";

const isMac = process.platform === "darwin";
const ID = `dev.netko.toasti.test${process.pid}`;

function bundle(dir: string, script: string): string {
  const app = join(dir, "Main.app");
  const main = join(app, "Contents/MacOS/app");
  mkdirSync(join(app, "Contents/MacOS"), { recursive: true });
  writeFileSync(
    join(app, "Contents/Info.plist"),
    `<?xml version="1.0" encoding="UTF-8"?><plist version="1.0"><dict><key>CFBundleIdentifier</key><string>${ID}</string><key>CFBundleExecutable</key><string>app</string><key>CFBundlePackageType</key><string>APPL</string></dict></plist>`,
  );
  writeFileSync(join(dir, "main.ts"), script);
  // A clone costs no space. Signed again, because a bundle's executable is signed with its Info.plist.
  for (const command of [["cp", "-c", process.execPath, main], ["codesign", "--force", "--sign", "-", app]])
    expect(Bun.spawnSync(command, { stderr: "ignore" }).exitCode).toBe(0);
  return main;
}

const listed = (): string => Bun.spawnSync(["lsappinfo", "list"]).stdout.toString().split(/^ *\d+\) /m).find((each) => each.includes(ID)) ?? "";

test.skipIf(!isMac)("macOS knows it as the app, out of the Dock, and only once it asks", async () => {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), "toasti-process-")));
  try {
    const main = bundle(
      dir,
      `import { registerMainProcess } from ${JSON.stringify(join(import.meta.dir, "../src/mac-process.ts"))};
      process.stdin.once("data", () => console.log(registerMainProcess()));
      console.log("ready");`,
    );
    const child = Bun.spawn([main, join(dir, "main.ts")], { stdin: "pipe", stdout: "pipe" });
    try {
      const output = child.stdout.getReader();
      const line = async () => new TextDecoder().decode((await output.read()).value).trim();
      expect(await line()).toBe("ready");
      expect(listed()).toBe("");
      child.stdin.write("go");
      child.stdin.flush();
      expect(await line()).toBe("true");
      expect(listed()).toContain(`pid = ${child.pid} `);
      expect(listed()).toContain('type="BackgroundOnly"');
    } finally {
      child.kill();
      await child.exited;
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test.skipIf(isMac)("does nothing off macOS", () => {
  expect(registerMainProcess()).toBe(false);
});
