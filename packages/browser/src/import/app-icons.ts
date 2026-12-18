/**
 * A browser's own app icon, where the desktop has one: its icon in the
 * freedesktop icon theme folders (hicolor, the largest PNG or the SVG), or
 * in `pixmaps`. None (Arc on Linux, a browser installed some other way)
 * shows its name alone. Only file names are looked at.
 */
import { existsSync } from "node:fs";
import { join } from "node:path";
import type { BrowserKind } from "./types.ts";

/** The icon names each browser's desktop entry uses (native packages, Flatpak, Snap). */
const NAMES: Record<BrowserKind, string[]> = {
  arc: ["arc"],
  chrome: ["google-chrome", "com.google.Chrome"],
  chromium: ["chromium", "chromium-browser", "org.chromium.Chromium"],
  brave: ["brave-browser", "com.brave.Browser"],
  vivaldi: ["vivaldi", "com.vivaldi.Vivaldi"],
  edge: ["microsoft-edge", "com.microsoft.Edge"],
  helium: ["helium", "net.imput.helium"],
  firefox: ["firefox", "org.mozilla.firefox"],
  zen: ["zen-browser", "zen", "app.zen_browser.zen"],
  safari: [],
};

const SIZES = ["256x256", "128x128", "96x96", "64x64", "48x48"];

/** The icon folders, from `XDG_DATA_DIRS` and the person's own, with Flatpak's exports. */
export function iconRoots(env: Record<string, string | undefined> = process.env): string[] {
  const home = env.HOME ?? "";
  const data = env.XDG_DATA_HOME?.startsWith("/") ? env.XDG_DATA_HOME : join(home, ".local", "share");
  const dirs = (env.XDG_DATA_DIRS || "/usr/local/share:/usr/share").split(":").filter((d) => d.startsWith("/"));
  return [
    data,
    join(data, "flatpak", "exports", "share"),
    "/var/lib/flatpak/exports/share",
    ...dirs,
  ].map((dir) => join(dir, "icons", "hicolor"));
}

export function appIcon(browser: BrowserKind, env: Record<string, string | undefined> = process.env, exists = existsSync): string | null {
  if (process.platform !== "linux" && env === process.env) return null;
  const roots = iconRoots(env);
  for (const name of NAMES[browser]) {
    for (const root of roots) {
      for (const size of SIZES) {
        const png = join(root, size, "apps", `${name}.png`);
        if (exists(png)) return png;
      }
      const svg = join(root, "scalable", "apps", `${name}.svg`);
      if (exists(svg)) return svg;
    }
    for (const pixmap of [`/usr/share/pixmaps/${name}.png`, `/usr/share/pixmaps/${name}.svg`]) if (exists(pixmap)) return pixmap;
  }
  return null;
}
