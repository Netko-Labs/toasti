/**
 * Toasti's shell, the M2 prototype: the plan's window (docs/plan.html)
 * in Metal, on stub data, until the bridge to Chrome's browser layer gives it
 * real tabs (docs/decisions.md, 2026-12-08).
 *
 *   bun src/main.tsx [--dark | --light] [--tv | --no-tv] [--chrome [url]] [-- chrome flags]
 *
 * Light or dark follows the desktop (the theme setting `system`, which the
 * command bar's "Theme: …" changes); --dark or --light keeps one for this
 * run. The theme, the sidebar's glass and whether the sidebar is pinned are
 * kept in the settings file (settings.ts, docs/settings.md).
 *
 * On a Dashi TV, or with --tv, Toasti is a TV's browser (`tv-mode.ts`,
 * docs/decisions.md "Toasti on a TV"): the page is the screen, Toasti's own
 * screens take a remote's ring, and it is Dark unless --light says otherwise.
 * --no-tv keeps the desktop's window on a TV.
 *
 * With --chrome the pages are real: Chrome (scripts/build-chromium dev
 * chrome) runs on the dashi Ozone platform as the page area's embed, and
 * the tabs are its own, through the bridge (docs/bridge.md). Linux only.
 *
 * Env: MIRIN_METAL_HOST (default ../mirin-browser's release host),
 * CHROMIUM_OUT (default chromium/src/out/Dev), TOASTI_SETTINGS (another
 * settings file).
 */
import { existsSync } from "node:fs";
import { join, resolve } from "node:path";
import { render, spawnNativeHost } from "@mirinjs/metal";
import { desktopPrefersDark } from "./bridge/appearance.ts";
import { type Agents, startAgents } from "./agents/index.ts";
import { defaultProfile, type Engine, startEngine } from "./bridge/engine.ts";
import { startTvTouch } from "./bridge/tv-touch.ts";
import { detectPlatform } from "./platform.ts";
import { prepareDefaultZoom, prepareStartup } from "./startup.ts";
import { isFirstRun, loadSettings, settingsPath, settingsSaver, writeSettings } from "./settings.ts";
import { describeExit } from "./exits.ts";
import { type FatalEvents, quitOnFatal } from "./fatal.ts";
import { ClipboardContext, OpenPathContext } from "./shell/clipboard.ts";
import { Shell } from "./shell/Shell.tsx";
import { setTraceSim, traceActionsPath } from "./shell/trace-actions.ts";
import type { TvOptions } from "./shell/tv/use-tv.ts";
import { loadSession, sessionPath, sessionSaver, writeSession } from "./state/session.ts";
import type { ThemeSetting } from "./state/types.ts";
import { tvMode } from "./tv-mode.ts";

const root = resolve(import.meta.dir, "../../..");
const TITLE_FONT = resolve(import.meta.dir, "../assets/fonts/BricolageGrotesque.ttf");
const host =
  process.env.MIRIN_METAL_HOST ?? resolve(root, "../mirin-browser/crates/mirin-metal/target/release/mirin-metal-host");
if (!existsSync(host)) {
  console.error(`browser: no host at ${host} (cargo build --release --bin mirin-metal-host)`);
  process.exit(1);
}

/** Toasti's name to the desktop: its window's app id, and its desktop entry's. */
const APP_ID = "dev.netko.toasti";
const all = Bun.argv.slice(2);
const split = all.indexOf("--");
const args = split === -1 ? all : all.slice(0, split);
const chromeFlags = split === -1 ? [] : all.slice(split + 1);
const tv = tvMode(args);
// A TV is watched in a dim room: Dark, unless this run says Light.
const kept: ThemeSetting | undefined = args.includes("--dark") ? "dark" : args.includes("--light") ? "light" : tv ? "dark" : undefined;
const platform = detectPlatform();
const path = settingsPath();
const firstRun = isFirstRun(path);
const settings = loadSettings(path);
const theme = kept ?? settings.theme;
const saver = settingsSaver((next) => writeSettings(next, path), firstRun ? null : settings);
// Which Space each tab is in, restored with Chrome's own session (docs/settings.md).
const sessionFile = sessionPath(path);
const session = loadSession(sessionFile);
const sessionSave = sessionSaver((next) => writeSession(next, sessionFile));

let engine: Engine | undefined;
let agents: Agents | undefined;
const chromeAt = args.indexOf("--chrome");
if (chromeAt !== -1) {
  const next = args[chromeAt + 1];
  const url = next && !next.startsWith("--") ? next : undefined;
  const out = process.env.CHROMIUM_OUT ?? resolve(root, "chromium/src/out/Dev");
  try {
    // Chrome starts in the shell's scheme; the bridge tells it each change.
    const dark = theme === "dark" || (theme === "system" && desktopPrefersDark());
    // Settings › Startup: off, Chrome starts without the last session's tabs.
    prepareStartup(defaultProfile(), settings.restore);
    // On a TV pages start large (Settings' `tvZoom`), as Chrome's own default zoom.
    prepareDefaultZoom(defaultProfile(), tv ? settings.tvZoom : null);
    engine = startEngine({ chrome: join(out, "chrome"), url, dark, extraFlags: chromeFlags });
    // Agents drive the pages over Chrome's DevTools pipe (`toasti mcp`, docs/agents.md).
    const started = engine;
    agents = startAgents((listener) => started.onCdp(listener));
  } catch (error) {
    console.error(`toasti: ${error instanceof Error ? error.message : error}`);
    process.exit(1);
  }
}

// A page's pictures come over its socket, not from Toasti's tree, and a host that keeps an unchanged
// subtree's drawing (mirin's retained subtrees) left a page's new frame unpainted until something else
// changed: on a TV, where little else does, a page stayed blank after Go until the pointer moved
// (Dashi's VM, 2026-12-18). So a TV's host keeps none, unless this run's environment says otherwise.
if (tv) process.env.MIRIN_METAL_RETAIN ??= "0";
const transport = spawnNativeHost(host, {
  title: "Toasti",
  appId: APP_ID,
  width: 1280,
  height: 820,
  // The controls sit in the sidebar where the platform allows it (Dashi,
  // macOS); elsewhere the window keeps a standard title bar.
  titleBar: "unified",
  // All of Toasti's own text is set in Bricolage Grotesque, which ships
  // with Toasti (OFL, assets/fonts/OFL.txt): the host registers the file as
  // it starts and sets the words (`font`) and the titles (`fontFamily:
  // "display"`) in it. A host from before app fonts keeps the desktop's sans.
  fonts: [TITLE_FONT],
  font: "Bricolage Grotesque",
  displayFont: "Bricolage Grotesque",
});
// Tracing presses keys and clicks in the window as the person would (`shell/trace-actions.ts`).
if (traceActionsPath(process.env) !== null) setTraceSim((command) => transport.simulate(command));
let stopping = false;
async function stop(code: number): Promise<void> {
  if (stopping) return;
  stopping = true;
  try {
    saver.flush();
    agents?.stop();
    sessionSave.flush();
    // Chrome quits as it would for the person, so it restores these tabs next time.
    await engine?.stop();
  } finally {
    // Whatever failed above, the window closes and the process ends.
    transport.close();
    process.exit(code);
  }
}
// The Metal host ending closes the window: the log says how it ended (a host that
// stopped on an error said why on its stderr, just before, from mirin's logger).
transport.onExit((exit) => {
  if (!stopping) console.error(`toasti: the Metal host ended with ${describeExit(exit)}; the window is gone, so Toasti quits`);
});
transport.onClose(() => void stop(0));
// Chrome quitting cleanly (Ctrl+Shift+Q) closes the window; crashing, the
// shell says so over the page and offers to restart it (Shell.tsx).
engine?.onExit((code) => {
  if (code === 0) void stop(0);
});
for (const signal of ["SIGINT", "SIGTERM"] as const) process.on(signal, () => void stop(0));
quitOnFatal((code) => void stop(code), process as FatalEvents);

// The sidebar's copy-link button copies through the host (`shell/clipboard.ts`).
const copyText = (text: string): void => {
  transport.desktop?.writeText(text).catch((error: unknown) => console.error(`toasti: copy failed: ${error}`));
};

// Downloads' "Open folder" opens the folder through the host (`shell/clipboard.ts`).
const desktop = transport.desktop;
const openPath = desktop
  ? (path: string): void => {
      desktop.openPath(path).catch((error: unknown) => console.error(`toasti: open failed: ${error}`));
    }
  : null;

// On a TV: Back on Start steps out of Toasti, which keeps running (the TV's home takes over), and
// Dashi is told what the remote's touch surface is for as the screen changes (`bridge/tv-touch.ts`).
const tvOptions: TvOptions | undefined = tv
  ? {
      onLeave: () => void desktop?.minimize().catch((error: unknown) => console.error(`toasti: leaving failed: ${error}`)),
      touch: startTvTouch(APP_ID),
    }
  : undefined;

render(
  <ClipboardContext.Provider value={copyText}>
  <OpenPathContext.Provider value={openPath}>
  <Shell
    platform={platform}
    engine={engine}
    settings={settings}
    theme={kept}
    onSettings={saver.save}
    session={session}
    onSession={sessionSave.save}
    agents={agents?.hub}
    // The welcome's sheets are a desktop's (importing, the sidebar's tour): a TV starts on Start.
    firstRun={firstRun && !tv}
    {...(tvOptions ? { tv: tvOptions } : {})}
  />
  </OpenPathContext.Provider>
  </ClipboardContext.Provider>,
  transport,
);
