/** Updates (docs/updates.md): what the updater does with a release, and what the shell says of it. */
import { expect, test } from "bun:test";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { UpdateCandidate } from "@mirinjs/metal";
import { macCommands, type MacMenu, menuState } from "../src/shell/mac-menu.ts";
import { updateWords } from "../src/shell/UpdateCard.tsx";
import type { Action } from "../src/state/types.ts";
import { stubState } from "../src/state/stub.ts";
import { installedRelease } from "../src/updates/channel.ts";
import { watchHealth } from "../src/updates/health.ts";
import { createUpdater, type UpdaterParts, type UpdateStatus } from "../src/updates/updater.ts";

function candidate(release: number, parts: Partial<UpdateCandidate> = {}): UpdateCandidate {
  return {
    release,
    size: 1,
    sha256: "",
    hasFailed: false,
    stage: async (progress) => {
      for (const received of [0, 50, 100]) progress?.({ received, total: 100 });
      return "/tmp/release";
    },
    installAndRestart: async (quit) => {
      await quit();
      return false;
    },
    ...parts,
  };
}

function fixture(find: UpdaterParts["find"]) {
  const seen: UpdateStatus[] = [];
  const log: string[] = [];
  const updater = createUpdater({
    find,
    settle: async () => log.push("settle"),
    quit: async () => {
      log.push("quit");
      return true;
    },
    now: () => 1000,
    log: (message) => log.push(message),
  });
  updater.subscribe(() => seen.push(updater.status()));
  return { updater, seen, log };
}

test("a release downloads by itself and waits for the person to restart", async () => {
  const { updater, seen, log } = fixture(async () => candidate(4));
  await Promise.all([updater.check(), updater.check()]);
  expect(seen.map(({ kind }) => kind)).toEqual(["checking", "downloading", "downloading", "downloading", "ready"]);
  expect(updater.status()).toEqual({ kind: "ready", release: 4 });
  // The last version is cleared before a new one is asked for, or it would block the swap.
  expect(log).toEqual(["settle"]);
  await updater.install();
  expect(log).toEqual(["settle", "quit"]);
});

test("a waiting release stays ready while a newer one is looked for", async () => {
  const releases: (UpdateCandidate | null | Error)[] = [candidate(4), candidate(4), new Error("offline"), candidate(5)];
  const { updater, seen } = fixture(async () => {
    const next = releases.shift() ?? null;
    if (next instanceof Error) throw next;
    return next;
  });
  await updater.check();
  seen.length = 0;
  await updater.check();
  await updater.check();
  expect(seen).toEqual([]);
  await updater.check();
  expect(seen).toEqual([{ kind: "ready", release: 5 }]);
});

test("a newer release that finishes during an install doesn't offer a second one", async () => {
  let swap = (): void => {};
  let download = (): void => {};
  const releases = [
    candidate(4, { installAndRestart: () => new Promise((done) => { swap = () => done(false); }) }),
    candidate(5, { stage: () => new Promise((done) => { download = () => done("/tmp/five"); }) }),
  ];
  const { updater } = fixture(async () => releases.shift() ?? null);
  await updater.check();
  const checking = updater.check();
  await Bun.sleep(1);
  const installing = updater.install();
  download();
  await checking;
  expect(updater.status()).toEqual({ kind: "installing", release: 4 });
  swap();
  await installing;
});

test("a release that was undone waits for the person, and a newer one doesn't", async () => {
  const releases = [candidate(4, { hasFailed: true }), candidate(4, { hasFailed: true }), candidate(5)];
  const { updater, seen } = fixture(async () => releases.shift() ?? null);
  await updater.check();
  expect(seen.map(({ kind }) => kind)).toEqual(["checking", "undone"]);
  expect(updateWords(updater.status(), 1000)).toMatchObject({ press: "retry", label: "Try again" });
  await updater.retry();
  expect(updater.status()).toEqual({ kind: "ready", release: 4 });
  await updater.check();
  expect(updater.status()).toEqual({ kind: "ready", release: 5 });
});

test("a copy works once pages load, until Chromium crashes", () => {
  let hello = (): void => {};
  let exit = (_code: number): void => {};
  const health = watchHealth({
    onHello: (listener) => { hello = listener; return () => {}; },
    onExit: (listener) => { exit = listener; return () => {}; },
  });
  const now = () => [health.isWorking(), health.hasLostPages()];
  expect(now()).toEqual([false, false]);
  hello();
  expect(now()).toEqual([true, false]);
  exit(0);
  expect(now()).toEqual([true, false]);
  exit(5);
  expect(now()).toEqual([false, true]);
  hello();
  expect(now()).toEqual([true, false]);
  expect(watchHealth(undefined).isWorking()).toBe(true);
});

test("nothing newer says when it was checked; a failure says which step failed", async () => {
  const quiet = fixture(async () => null);
  await quiet.updater.check();
  expect(quiet.updater.status()).toEqual({ kind: "current", checkedAt: 1000 });

  const offline = fixture(async () => Promise.reject(new Error("offline")));
  await offline.updater.check();
  expect(offline.updater.status()).toEqual({ kind: "failed", what: "check" });
  expect(offline.log.at(-1)).toContain("offline");

  const refused = fixture(async () =>
    candidate(4, { installAndRestart: async () => Promise.reject(new Error("changed")) }),
  );
  await refused.updater.check();
  await refused.updater.install();
  expect(refused.updater.status()).toEqual({ kind: "failed", what: "install" });
  await refused.updater.check();
  expect(refused.updater.status()).toEqual({ kind: "ready", release: 4 });
});

test("only a released copy has a number, and it is a plain positive integer", () => {
  const dir = mkdtempSync(join(tmpdir(), "toasti-release-"));
  try {
    const file = join(dir, "RELEASE");
    expect(installedRelease(file)).toBeNull();
    for (const [text, release] of [["12\n", 12], ["0", null], ["1.5", null], ["12 or so", null], ["", null]] as const) {
      writeFileSync(file, text);
      expect(installedRelease(file)).toBe(release);
    }
    expect(installedRelease()).toBeNull();
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("About offers a press only when there is something to do", () => {
  const words = (status: UpdateStatus) => updateWords(status, 1000);
  expect(words({ kind: "current", checkedAt: 1000 })).toMatchObject({ title: "Toasti is up to date", detail: "Checked just now", press: "check" });
  expect(words({ kind: "downloading", share: 0.421 }).detail).toStartWith("42%");
  expect(words({ kind: "ready", release: 4 }).press).toBe("install");
  for (const status of [{ kind: "checking" }, { kind: "downloading", share: 0 }, { kind: "installing", release: 4 }] as const)
    expect(words(status).press).toBeUndefined();
});

test("the Toasti menu checks for updates, then restarts into one", () => {
  const log: (string | Action)[] = [];
  const nothing = async (): Promise<void> => {};
  const menu: MacMenu = {
    desktop: { minimize: nothing, toggleZoom: nothing, focus: nothing, setApplicationMenu: nothing, onApplicationMenu: () => () => {} },
    edit: () => {},
    quit: () => {},
  };
  const commands = (status?: UpdateStatus) =>
    macCommands(
      menu,
      menuState(stubState(false)),
      (action) => log.push(action),
      status ? { status, check: () => log.push("check"), retry: () => log.push("retry"), install: () => log.push("install") } : null,
    );
  const label = (status?: UpdateStatus) =>
    commands(status).menus[0]?.items.flatMap((item) => (item.type === "command" && item.id === "update" ? [item.label] : []));
  expect(label()).toEqual([]);
  expect(label({ kind: "current", checkedAt: null })).toEqual(["Check for Updates…"]);
  expect(label({ kind: "ready", release: 4 })).toEqual(["Restart to Update"]);
  commands({ kind: "current", checkedAt: null }).select("update");
  commands({ kind: "ready", release: 4 }).select("update");
  commands({ kind: "installing", release: 4 }).select("update");
  expect(log).toEqual([{ type: "openPage", page: "about" }, "check", "install"]);
});
