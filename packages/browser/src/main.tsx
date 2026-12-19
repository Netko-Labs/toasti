/**
 * Toasti's Metal shell. Without --chrome it uses the development stub.
 *
 *   bun src/main.tsx [--dark | --light] [--chrome [url]] [-- chrome flags]
 *
 * Light or dark follows the desktop (the theme setting `system`, which the
 * command bar's "Theme: …" changes); --dark or --light keeps one for this
 * run. The theme, the sidebar's glass and whether the sidebar is pinned are
 * kept in the settings file (settings.ts, docs/settings.md).
 *
 * With --chrome the pages are real: Chrome (scripts/build-chromium dev
 * chrome) runs on the dashi Ozone platform as the page area's embed, and
 * the tabs are its own, through the bridge (docs/bridge.md). On Windows
 * WinPerf runs behind Metal through its DevTools pipe (windows/).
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
import { detectPlatform } from "./platform.ts";
import { prepareStartup } from "./startup.ts";
import { isFirstRun, loadSettings, settingsPath, settingsSaver, writeSettings } from "./settings.ts";
import { describeExit } from "./exits.ts";
import { type FatalEvents, quitOnFatal } from "./fatal.ts";
import { ClipboardContext, OpenPathContext } from "./shell/clipboard.ts";
import { Shell } from "./shell/Shell.tsx";
import { setTraceSim, traceActionsPath } from "./shell/trace-actions.ts";
import { loadSession, sessionPath, sessionSaver, writeSession } from "./state/session.ts";
import type { ThemeSetting } from "./state/types.ts";

const root = resolve(import.meta.dir, "../../..");
const TITLE_FONT = resolve(import.meta.dir, "../assets/fonts/BricolageGrotesque.ttf");
const windows = process.platform === "win32";
const host =
  process.env.MIRIN_METAL_HOST ?? resolve(root, "../mirin-browser/crates/mirin-metal/target/release/mirin-metal-host" + (windows ? ".exe" : ""));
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
if (chromeAt !== -1) {
  const next = args[chromeAt + 1];
  const url = next && !next.startsWith("--") ? next : undefined;
  const out = process.env.CHROMIUM_OUT ?? resolve(root, windows ? "chromium/src/out/WinPerf" : "chromium/src/out/Dev");
  try {
    // Chrome starts in the shell's scheme; the bridge tells it each change.
    const dark = theme === "dark" || (theme === "system" && desktopPrefersDark());
    if (windows) {
      const { startWindowsEngine } = await import("./bridge/windows/engine.ts");
      engine = await startWindowsEngine({ chrome: join(out, "chrome.exe"), url, dark, extraFlags: chromeFlags });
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

const transport = spawnNativeHost(host, {
  title: "Toasti",
  appId: "dev.netko.toasti",
  width: windows ? 1120 : 1280,
  height: windows ? 680 : 820,
  // The controls sit in the sidebar where the platform allows it (Dashi,
  // macOS); elsewhere the window keeps a standard title bar.
  titleBar: windows ? "standard" : "unified",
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
    firstRun={firstRun}
  />
  </OpenPathContext.Provider>
  </ClipboardContext.Provider>,
  transport,
);
