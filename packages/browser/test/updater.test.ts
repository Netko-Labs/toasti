/** Updates (docs/updates.md): when a copy counts as working, and what the shell says of a release. */
import { expect, test } from "bun:test";
import { macCommands, type MacMenu, menuState } from "../src/shell/mac-menu.ts";
import { updateWords } from "../src/shell/UpdateCard.tsx";
import type { LiveStatus } from "../src/shell/updates.ts";
import type { Action } from "../src/state/types.ts";
import { stubState } from "../src/state/stub.ts";
import { startUpdates, UPDATE_KEY, watchHealth } from "../src/updates/index.ts";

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

test("only a released copy looks for updates", async () => {
  const updater = startUpdates(async () => Promise.reject(new Error("closed")), watchHealth(undefined));
  await updater.check();
  await updater.restart();
  expect(updater.status()).toEqual({ kind: "unsupported" });
});

test("the pinned key is one raw Ed25519 public key", () => {
  expect(Buffer.from(UPDATE_KEY, "base64")).toHaveLength(32);
  expect(Buffer.from(UPDATE_KEY, "base64").toString("base64")).toBe(UPDATE_KEY);
});

test("About offers a press only when there is something to do", () => {
  const words = (status: LiveStatus) => updateWords(status, 1000);
  expect(words({ kind: "current", checkedAt: 1000 })).toMatchObject({ title: "Toasti is up to date", detail: "Checked just now", press: "check" });
  expect(words({ kind: "downloading", release: "0.3.0", share: 0.421 }).detail).toStartWith("42%");
  expect(words({ kind: "ready", release: "0.3.0" })).toMatchObject({ title: "Toasti 0.3.0 is ready", press: "restart" });
  expect(words({ kind: "undone", release: "0.3.0" })).toMatchObject({ title: "Toasti 0.3.0 didn't work", press: "retry" });
  expect(words({ kind: "failed", during: "check" }).title).not.toBe(words({ kind: "failed", during: "install" }).title);
  for (const status of [{ kind: "checking" }, { kind: "downloading", release: "0.3.0", share: 0 }, { kind: "installing", release: "0.3.0" }] as const)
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
  const commands = (status?: LiveStatus) =>
    macCommands(
      menu,
      menuState(stubState(false)),
      (action) => log.push(action),
      status ? { status, check: () => log.push("check"), retry: () => log.push("retry"), restart: () => log.push("restart") } : null,
    );
  const label = (status?: LiveStatus) =>
    commands(status).menus[0]?.items.flatMap((item) => (item.type === "command" && item.id === "update" ? [item.label] : []));
  expect(label()).toEqual([]);
  expect(label({ kind: "current", checkedAt: null })).toEqual(["Check for Updates…"]);
  expect(label({ kind: "ready", release: "0.3.0" })).toEqual(["Restart to Update"]);
  commands({ kind: "current", checkedAt: null }).select("update");
  commands({ kind: "ready", release: "0.3.0" }).select("update");
  commands({ kind: "installing", release: "0.3.0" }).select("update");
  expect(log).toEqual([{ type: "openPage", page: "about" }, "check", "restart"]);
});
