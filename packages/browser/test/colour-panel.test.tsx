/**
 * The sidebar's colour panel (`shell/GlassPanel.tsx`): where it stands beside the sidebar, its
 * controls and their names, and a drag that shows the colour at once but keeps it only when the
 * button lifts.
 */
import { describe, expect, test } from "bun:test";
import { type NativeTransport, render } from "@mirinjs/metal";
import { DEFAULT_GLASS, type GlassSettings, tintHex } from "../src/glass.ts";
import { supportsLiquidGlass } from "../src/platform.ts";
import { PALETTE } from "../src/palette.ts";
import { GlassPanel } from "../src/shell/GlassPanel.tsx";
import { PANEL_HEIGHT, PANEL_WIDTH, panelPlace } from "../src/shell/panel-place.ts";
import { SIDEBAR_WIDTH } from "../src/shell/Sidebar.tsx";
import type { Action } from "../src/state/types.ts";
import { THEMES } from "../src/themes.ts";

type Node = { type: string; props?: Record<string, unknown>; children?: unknown[] };

function labels(node: unknown, out: string[] = []): string[] {
  if (!node || typeof node !== "object") return out;
  const { props = {}, children = [] } = node as Node;
  const label = (props.access as { label?: unknown } | undefined)?.label;
  if (typeof label === "string") out.push(label);
  for (const child of children) labels(child, out);
  return out;
}

function find(node: unknown, label: string): Node | null {
  if (!node || typeof node !== "object") return null;
  const { props, children = [] } = node as Node;
  if ((props?.access as { label?: string } | undefined)?.label === label) return node as Node;
  for (const child of children) {
    const match = find(child, label);
    if (match) return match;
  }
  return null;
}

interface Panel {
  tree: () => unknown;
  send: (event: unknown) => Promise<void>;
  press: (label: string) => Promise<void>;
  close: () => void;
}

async function open(glass: GlassSettings, o: { dispatch?: (action: Action) => void; onPreview?: (glass: GlassSettings | null) => void; dark?: boolean; mac?: boolean; drawing?: boolean; sharp?: boolean } = {}): Promise<Panel> {
  let last = "";
  let feed: ((event: unknown) => void) | null = null;
  const transport = {
    send(line: string) {
      if (line.startsWith('{"type"')) last = line;
    },
    onEvent(handler: (event: unknown) => void) {
      feed = handler;
    },
    onClose() {},
    simulate() {},
    close() {},
  } as unknown as NativeTransport;
  const { mac = false, dark = false } = o;
  const place = panelPlace({ mac, side: "left", sidebar: "pinned", windowWidth: 1200, windowHeight: 800 });
  const root = render(
    <GlassPanel
      glass={glass}
      accent="pepper"
      dark={dark}
      sharp={o.sharp ?? true}
      drawing={o.drawing ?? true}
      place={place}
      dispatch={o.dispatch ?? (() => {})}
      onPreview={o.onPreview ?? (() => {})}
    />,
    transport,
  );
  const settle = (ms: number): Promise<void> => new Promise((done) => setTimeout(done, ms));
  await settle(20);
  const send = async (event: unknown): Promise<void> => {
    (feed as ((event: unknown) => void) | null)?.(event);
    await settle(5);
  };
  const tree = (): unknown => JSON.parse(last);
  return {
    tree,
    send,
    press: async (label) => send({ type: "press", nodeId: find(tree(), label)?.props?.id }),
    close: () => root.unmount(),
  };
}

type Page = "Themes" | "Colours";

async function tree(glass: GlassSettings, page: Page = "Colours", o: Parameters<typeof open>[1] = {}): Promise<unknown> {
  const panel = await open(glass, o);
  await panel.press(page);
  const shown = panel.tree();
  panel.close();
  return shown;
}

describe("where the colour panel stands", () => {
  test("beside the sidebar on its side: pinned, peeking or hidden", () => {
    expect(panelPlace({ side: "left", sidebar: "pinned", windowWidth: 1200, windowHeight: 800 })).toEqual({
      edge: "left",
      offset: SIDEBAR_WIDTH + 12,
      width: PANEL_WIDTH,
      tight: false,
    });
    expect(panelPlace({ side: "right", sidebar: "pinned", windowWidth: 1200, windowHeight: 800 }).edge).toBe("right");
    const peeking = panelPlace({ side: "right", sidebar: "floating", windowWidth: 1200, windowHeight: 800 });
    expect(peeking.offset).toBeGreaterThan(SIDEBAR_WIDTH + 12);
    expect(panelPlace({ side: "left", sidebar: "hidden", windowWidth: 1200, windowHeight: 800 }).offset).toBeLessThan(40);
  });

  test("the Mac colour panel follows the compact pinned sidebar, on either side", () => {
    for (const side of ["left", "right"] as const) {
      const place = panelPlace({ side, mac: true, sidebar: "pinned", windowWidth: 840, windowHeight: 900 });
      expect(place.offset).toBe(196 + 12);
      expect(place.edge).toBe(side);
    }
  });

  test("a small window keeps it inside, narrower and scrolling where it must", () => {
    const narrow = panelPlace({ side: "left", sidebar: "pinned", windowWidth: 420, windowHeight: 800 });
    expect(narrow.offset + narrow.width).toBeLessThanOrEqual(420 - 8);
    const tiny = panelPlace({ side: "right", sidebar: "pinned", windowWidth: 220, windowHeight: 300 });
    expect(tiny.width).toBeLessThanOrEqual(220 - 16);
    expect(tiny.offset).toBeGreaterThanOrEqual(8);
    expect(tiny.tight).toBe(true);
    expect(panelPlace({ side: "left", sidebar: "pinned", windowWidth: 1200, windowHeight: PANEL_HEIGHT + 40 }).tight).toBe(false);
  });
});

describe("the colour panel's controls", () => {
  test("the Mac material selector reflects the saved choice, with no opacity on solid glass", async () => {
    const panel = await tree(DEFAULT_GLASS, "Themes", { mac: true });
    if (!supportsLiquidGlass) {
      expect(labels(panel)).toContain("Frosted glass");
      expect(labels(panel)).not.toContain("Liquid Glass");
      return;
    }
    expect(find(panel, "Liquid Glass")?.props?.access).toMatchObject({ checked: true });
    const frosted = await tree({ ...DEFAULT_GLASS, macStyle: "frosted" }, "Themes", { mac: true });
    expect(find(frosted, "Frosted")?.props?.access).toMatchObject({ checked: true });
    const solid = await tree({ ...DEFAULT_GLASS, on: false }, "Themes", { mac: true });
    expect(find(solid, "Solid")?.props?.access).toMatchObject({ checked: true });
    expect(labels(solid)).not.toContain("Opacity");
    expect(labels(await tree(DEFAULT_GLASS, "Themes", { mac: true, dark: true, drawing: false }))).not.toContain("Opacity");
  });

  test("the automatic tint has equal halves inside a separate rim, even when deselected", async () => {
    for (const tint of ["auto", "sky"]) {
      const control = find(await tree({ ...DEFAULT_GLASS, tint }), "Match light and dark");
      expect(control?.props?.access).toMatchObject({ selected: tint === "auto" });
      expect(control?.children?.[0]).toMatchObject({
        props: { direction: "row", width: 18, height: 18 },
        children: [false, true].map((dark) => ({
          type: "svg",
          props: { width: 8, height: 16, color: tintHex("auto", dark) },
        })),
      });
    }
  });

  test("the two rows show the ten tints in order and preview the active theme", async () => {
    for (const dark of [false, true]) {
      const panel = await tree(DEFAULT_GLASS, "Colours", { dark });
      const names = PALETTE.map((entry) => entry.name);
      expect(labels(panel, []).filter((label) => names.includes(label))).toEqual(names);
      for (const entry of PALETTE) {
        expect(find(panel, entry.name)?.children?.[0]).toMatchObject({
          props: { width: 26, height: 26, background: tintHex(entry.id, dark) },
        });
      }
    }
  });

  test("every control has a name; Opacity and Blur only while frosted; no paragraph", async () => {
    const on = labels(await tree(DEFAULT_GLASS), []);
    for (const name of [
      "Sidebar colour",
      "Reset sidebar colour",
      "Match light and dark",
      "Sky",
      "Pepper",
      "Hue",
      "HEX",
      "Grain",
      "Frosted glass",
      "Opacity",
      "Blur: Medium",
    ]) {
      expect(on.some((label) => label.startsWith(name))).toBe(true);
    }
    expect(on.some((label) => label.startsWith("Saturation"))).toBe(true);
    const off = labels(await tree({ ...DEFAULT_GLASS, on: false }), []);
    expect(off).not.toContain("Opacity");
    expect(off.some((label) => label.startsWith("Blur"))).toBe(false);
  });
});

describe("dragging in the colour panel", () => {
  test("shows the glass at once and keeps it once, when the button lifts", async () => {
    const kept: Action[] = [];
    const previews: (GlassSettings | null)[] = [];
    const panel = await open({ ...DEFAULT_GLASS, tint: "#FAF9F6" }, { sharp: false, dispatch: (action) => kept.push(action), onPreview: (glass) => previews.push(glass) });
    const slider = find(panel.tree(), "Opacity")?.props?.id;
    if (typeof slider !== "string") throw new Error("no opacity slider");
    const bounds = { x: 100, y: 0, width: 100, height: 20 };
    for (const [phase, x] of [["down", 120], ["move", 150], ["move", 180], ["up", 190]] as const) {
      await panel.send({ type: "pointer", nodeId: slider, phase, x, y: 10, bounds });
    }
    panel.close();
    const sets = kept.filter((action) => action.type === "setGlass");
    expect(sets).toHaveLength(1);
    expect(previews.filter((glass) => glass !== null).length).toBeGreaterThanOrEqual(3);
    expect(previews.at(-1)).toBeNull();
    // Flour's floor, blurred, is 47%: the slider runs 47–95, and 90% of the way is 90%.
    expect(sets[0]).toEqual({ type: "setGlass", glass: { opacity: 90 } });
  });
});

describe("themes and gradients in the colour panel", () => {
  test("opens on the page that shows what is worn, and a theme sets sidebar and accent at once", async () => {
    const kept: Action[] = [];
    const panel = await open({ ...DEFAULT_GLASS, tint: "aurora" }, { dispatch: (action) => kept.push(action) });
    const names = labels(panel.tree()).filter((label) => label.startsWith("Theme: "));
    expect(names).toEqual(["Theme: Match light and dark", ...THEMES.map((theme) => `Theme: ${theme.name}`), "Theme: Your own colours"]);
    expect(find(panel.tree(), "Theme: Aurora")?.props?.access).toMatchObject({ checked: true });
    await panel.press("Theme: Neon");
    expect(kept).toEqual([{ type: "wearTheme", theme: "neon" }]);
    await panel.press("Theme: Your own colours");
    expect(labels(panel.tree())).toContain("Colour 1 of 3: #B6F5DF");
    panel.close();
    const own = await open({ ...DEFAULT_GLASS, tint: "#112233" });
    expect(labels(own.tree())).toContain("Colour 1 of 1: #112233");
    expect(labels(own.tree())).not.toContain("Direction");
    own.close();
  });

  test("changing a theme's colour makes it the person's own, its direction and grain kept", async () => {
    const kept: Action[] = [];
    const panel = await open({ ...DEFAULT_GLASS, tint: "aurora" }, { dispatch: (action) => kept.push(action) });
    await panel.press("Colours");
    await panel.press("Colour 2 of 3: #B9DCFF");
    await panel.press("Jam");
    await panel.press("Remove colour 2");
    panel.close();
    expect(kept).toEqual([
      { type: "setGlass", glass: { tint: "#B6F5DF", blend: ["jam", "#DCC8FF"], angle: 170, grain: 20 } },
      { type: "setGlass", glass: { tint: "#B6F5DF", blend: ["#DCC8FF"], angle: 170, grain: 20 } },
    ]);
  });

  test("a second colour is added beside the first, never a fourth", async () => {
    const kept: Action[] = [];
    const panel = await open({ ...DEFAULT_GLASS, tint: "sky" }, { dispatch: (action) => kept.push(action) });
    await panel.press("Add a colour");
    panel.close();
    expect(kept).toEqual([{ type: "setGlass", glass: { tint: "sky", blend: [expect.stringMatching(/^#[0-9A-F]{6}$/)] } }]);
    const full = labels(await tree({ ...DEFAULT_GLASS, tint: "sky", blend: ["jam", "fig"] }));
    expect(full).not.toContain("Add a colour");
    expect(full).toContain("Direction");
  });
});
