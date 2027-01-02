/**
 * Toasti's shell, the M2 prototype: the plan's window (docs/plan.html)
 * in Metal, on stub data, until the bridge to Chrome's browser layer gives it
 * real tabs (docs/decisions.md, 2026-12-08).
 *
 *   bun src/main.tsx [--dark | --light] [--chrome [url]] [-- chrome flags]
 *
 * Light or dark follows the desktop (the theme setting `system`, which the
 * command bar's "Theme: …" changes); --dark or --light keeps one for this
 * run. The theme, the sidebar's glass and whether the sidebar is pinned are
 * kept in the settings file (settings.ts, docs/settings.md).
 *
 * --chrome connects the page embed to the Dashi Ozone bridge on Linux
 * and to the Perf Chromium page stream on macOS (docs/mac-perf.md).
 *
 * Env: MIRIN_METAL_HOST (default ../mirin's release host),
 * CHROMIUM_OUT (signed Perf on macOS, otherwise chromium/src/out/Dev), TOASTI_SETTINGS (another
 * settings file).
 */
import { existsSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { render, spawnNativeHost } from "@mirinjs/metal";
import { desktopPrefersDark } from "./bridge/appearance.ts";
import { type Agents, startAgents } from "./agents/index.ts";
import { defaultProfile, type Engine, startEngine } from "./bridge/engine.ts";
import { startMacEngine } from "./bridge/mac-engine.ts";
import { withFilePanels } from "./bridge/mac-files.ts";
import { registerMainProcess } from "./mac-process.ts";
import { assets, packaged } from "./paths.ts";
import { detectPlatform } from "./platform.ts";
import { prepareStartup } from "./startup.ts";
import { isFirstRun, loadSettings, settingsPath, settingsSaver, writeSettings } from "./settings.ts";
import { describeExit, isOrderlyExit } from "./exits.ts";
import { type FatalEvents, quitOnFatal } from "./fatal.ts";
import { ClipboardContext, OpenPathContext } from "./shell/clipboard.ts";
import { NativeMenuContext } from "./shell/native-menu.tsx";
import { Shell } from "./shell/Shell.tsx";
import { UpdaterContext } from "./shell/updates.ts";
import { setTraceSim, traceActionsPath } from "./shell/trace-actions.ts";
import { loadSession, reopenedTabs, sessionPath, sessionSaver, writeSession } from "./state/session.ts";
import type { ThemeSetting } from "./state/types.ts";
import { APP_ID, startUpdates, watchHealth } from "./updates/index.ts";

const root = resolve(import.meta.dir, "../../..");
const TITLE_FONT = resolve(assets, "fonts/BricolageGrotesque.ttf");
const host =
  process.env.MIRIN_METAL_HOST ?? (packaged ? resolve(process.execPath, "../mirin-metal-host")
    : resolve(root, "../mirin/crates/mirin-metal/target/release/mirin-metal-host"));
if (!existsSync(host)) {
  console.error(`browser: no host at ${host} (cargo build --release --bin mirin-metal-host)`);
  process.exit(1);
}

const all = Bun.argv.slice(2);
const split = all.indexOf("--");
const args = split === -1 ? all : all.slice(0, split);
const chromeFlags = split === -1 ? [] : all.slice(split + 1);
const kept: ThemeSetting | undefined = args.includes("--dark") ? "dark" : args.includes("--light") ? "light" : undefined;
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
if (chromeAt !== -1 || (packaged && platform === "mac" && !args.includes("--stub"))) {
  const next = args[chromeAt + 1];
  const url = next && !next.startsWith("--") ? next : undefined;
  try {
    const out = process.env.CHROMIUM_OUT ?? (packaged ? resolve(process.execPath, "../../Frameworks")
      : platform === "mac" ? readFileSync(join(root, "chromium/out/current-mac-perf"), "utf8").trim()
      : resolve(root, "chromium/src/out/Dev"));
    // Chrome starts in the shell's scheme; the bridge tells it each change.
    const dark = theme === "dark" || (theme === "system" && desktopPrefersDark());
    if (platform === "mac") {
      engine = startMacEngine({
        chrome: join(out, "Chromium.app/Contents/MacOS/Chromium"), url, dark,
        profile: process.env.TOASTI_CHROMIUM_PROFILE, extraFlags: chromeFlags,
        tabs: settings.restore ? reopenedTabs(session) : [],
      });
    } else {
      // Settings › Startup: off, Chrome starts without the last session's tabs.
      prepareStartup(defaultProfile(), settings.restore);
      engine = startEngine({ chrome: join(out, "chrome"), url, dark, extraFlags: chromeFlags });
      // Agents drive the pages over Chrome's DevTools pipe (`toasti mcp`, docs/agents.md).
      const started = engine;
      agents = startAgents((listener) => started.onCdp(listener));
    }
  } catch (error) {
    console.error(`toasti: ${error instanceof Error ? error.message : error}`);
    process.exit(1);
  }
}

if (packaged && !registerMainProcess() && platform === "mac") console.error("toasti: macOS didn't register the main process");
const transport = spawnNativeHost(host, {
  title: "Toasti",
  appId: APP_ID,
  width: 1280,
  height: 820,
  // Keep the pinned sidebar, search field and setup actions usable at the smallest size.
  ...(platform === "mac" ? { minWidth: 480, minHeight: 370 } : {}),
  // The controls sit in the sidebar where the platform allows it (Dashi,
  // macOS); elsewhere the window keeps a standard title bar.
  titleBar: "unified",
  // Keep Bricolage for display titles. Mac controls and reading text use
  // the system family so small text has regular, medium and semibold cuts.
  fonts: [TITLE_FONT],
  font: platform === "mac" ? ".SystemUIFont" : "Bricolage Grotesque",
  displayFont: "Bricolage Grotesque",
});
if (platform === "mac" && engine && transport.desktop) engine = withFilePanels(engine, transport.desktop);
// Tracing presses keys and clicks in the window as the person would (`shell/trace-actions.ts`).
if (traceActionsPath(process.env) !== null) setTraceSim((command) => transport.simulate(command));
let stopping = false;
const hostExit = new Promise<void>((done) => transport.onExit(() => done()));
async function closeAll(): Promise<void> {
  stopping = true;
  try {
    saver.flush();
    agents?.stop();
    sessionSave.flush();
    // Chrome quits as it would for the person, so it restores these tabs next time.
    await engine?.stop();
  } finally {
    // Whatever failed above, the window closes.
    transport.close();
  }
}
async function stop(code: number): Promise<void> {
  if (stopping) return;
  try {
    await closeAll();
  } finally {
    // An update that ends in a crash is undone at the next start, so its exit code says so.
    process.exit(code === 0 && health.hasLostPages() ? 1 : code);
  }
}
const health = watchHealth(engine);
// An update starts the new version in this process, so the old window has to be gone first.
const updater = startUpdates(async () => {
  await closeAll();
  await Promise.race([hostExit, Bun.sleep(2000)]);
}, health);
// The Metal host ending closes the window: the log says how it ended (a host that
// stopped on an error said why on its stderr, just before, from mirin's logger).
transport.onExit((exit) => {
  if (stopping) return;
  console.error(`toasti: the Metal host ended with ${describeExit(exit)}; the window is gone, so Toasti quits`);
  if (!isOrderlyExit(exit)) void stop(1);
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

render(
  <UpdaterContext.Provider value={updater}>
  <ClipboardContext.Provider value={copyText}>
  <OpenPathContext.Provider value={openPath}>
  <NativeMenuContext.Provider value={platform === "mac" && desktop ? desktop.popupMenu : null}>
  <Shell
    platform={platform}
    engine={engine}
    settings={settings}
    theme={kept}
    onSettings={saver.save}
    session={session}
    onSession={sessionSave.save}
    agents={agents?.hub}
    macMenu={platform === "mac" ? {
      desktop,
      // Dispatch to the focused Metal field or Chromium page, through
      // the window's own key bindings. No system-wide keystrokes.
      edit: (keystroke) => transport.simulate({ kind: "key", keystroke }),
      quit: () => void stop(0),
    } : undefined}
    firstRun={firstRun}
  />
  </NativeMenuContext.Provider>
  </OpenPathContext.Provider>
  </ClipboardContext.Provider>
  </UpdaterContext.Provider>,
  transport,
);
