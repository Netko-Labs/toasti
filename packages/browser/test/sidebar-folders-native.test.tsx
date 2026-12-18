import { expect, test } from "bun:test";
import { render, spawnNativeHost, View } from "@mirinjs/metal";
import { useReducer } from "react";
import { glassLook } from "../src/glass.ts";
import { newGeometry } from "../src/shell/drag.ts";
import { Sidebar, SIDEBAR_WIDTH } from "../src/shell/Sidebar.tsx";
import { currentSpace, reduce } from "../src/state/reduce.ts";
import { stubState } from "../src/state/stub.ts";

const binary = process.env.MIRIN_METAL_TEST_HOST;

test.skipIf(process.platform !== "darwin" || !binary)(
  "the right sidebar accepts tab drops on empty and collapsed folders",
  async () => {
    if (!binary) throw new Error("Set MIRIN_METAL_TEST_HOST");
    const base = stubState();
    const initial = reduce({ ...base, pins: [], prefs: { ...base.prefs, sidebarSide: "right" } }, { type: "newFolder", tabs: [] });
    const folder = currentSpace(initial).folders[0]!;
    const geometry = newGeometry();
    const look = glassLook(initial.glass, false, { available: false, drawing: false });
    function App() {
      const [state, dispatch] = useReducer(reduce, initial);
      return (
        <View style={{ flex: 1, flexDirection: "row", justifyContent: "flex-end" }}>
          <View style={{ width: SIDEBAR_WIDTH }}>
            <Sidebar state={state} dispatch={dispatch} platform="mac" look={look} geometry={geometry} />
          </View>
        </View>
      );
    }
    const host = spawnNativeHost(binary, { title: "Toasti folder check", width: 900, height: 720, titleBar: "unified" });
    const root = render(<App />, host);
    async function until(label: string, ready: () => boolean) {
      const end = Date.now() + 6000;
      while (!ready()) {
        if (Date.now() >= end) throw new Error(`Timed out waiting for ${label}`);
        await Bun.sleep(20);
      }
    }
    async function drop(id: string) {
      const row = geometry.rows.get(id)!;
      const target = geometry.folders.get(folder.id)!;
      host.simulate({ kind: "down", x: row.x + 72, y: row.y + row.height / 2 });
      host.simulate({ kind: "move", x: target.x + 72, y: target.y + target.height / 2 });
      host.simulate({ kind: "up" });
      await until(`${id} inside the folder`, () => geometry.rows.get(id)?.folder === folder.id);
    }
    try {
      await until("initial layout", () => geometry.folders.has(folder.id) && geometry.rows.has("stock"));
      const target = geometry.folders.get(folder.id)!;
      expect(target.x).toBeGreaterThan(450);
      await drop("stock");
      host.simulate({ kind: "down", x: target.x + 72, y: target.y + target.height / 2 });
      host.simulate({ kind: "up" });
      await until("collapsed folder", () => !geometry.rows.has("stock"));
      await drop("kombu");
      expect(geometry.rows.get("stock")?.folder).toBe(folder.id);
      expect(root.lastTree()).toContain(`Folder ${folder.name}, 2 tabs`);
    } finally {
      root.unmount();
      host.close();
    }
  },
  30000,
);
