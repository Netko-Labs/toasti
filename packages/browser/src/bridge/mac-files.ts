/** Chromium's file dialogs on macOS are the system's own panels, opened by the Metal host
 * (docs/bridge.md, "Files"). A folder the person picks there needs no separate access prompt. */
import { homedir } from "node:os";
import { basename, dirname, isAbsolute } from "node:path";
import type { DesktopServices } from "@mirinjs/metal";
import type { Engine } from "./engine.ts";
import type { FileRequest } from "./protocol.ts";

export type FilePanels = Pick<DesktopServices, "openDialog" | "saveDialog" | "confirm">;

/** The engine quits on a message of 1 MiB. */
const MAX_PATHS_BYTES = 1000 * 1000;

async function pick(panels: FilePanels, request: FileRequest): Promise<string[] | null> {
  switch (request.kind) {
    case "open":
    case "openMulti":
      return panels.openDialog({ multiple: request.kind === "openMulti" });
    case "folder": {
      const folder = await panels.openDialog({ directory: true });
      if (!folder?.[0]) return null;
      const allowed = await panels.confirm(
        `Give this page every file in “${basename(folder[0]) || folder[0]}”?`,
        "It can read the whole folder, with the folders inside it. Only continue if you trust the page.",
      );
      return allowed ? folder : null;
    }
    case "save": {
      const whole = isAbsolute(request.path);
      const path = await panels.saveDialog({
        directory: whole ? dirname(request.path) : homedir(),
        name: basename(request.path) || "Untitled",
      });
      return path === null ? null : [path];
    }
  }
}

/** `engine`, with its file requests answered by `panels` and never passed on to the shell. */
export function withFilePanels(engine: Engine, panels: FilePanels): Engine {
  const listeners = new Set<Parameters<Engine["onRequest"]>[0]>();
  const waiting = new Set<number>();
  let isOpen = false;

  async function ask(request: FileRequest): Promise<void> {
    waiting.add(request.id);
    let paths: string[] | null = null;
    // A panel leaves the page usable, so it can be asked for another. One is enough.
    if (!isOpen) {
      isOpen = true;
      try {
        paths = await pick(panels, request);
      } catch (error) {
        console.error(`toasti: the file panel failed: ${error}`);
      } finally {
        isOpen = false;
      }
    }
    // The page or the engine went away meanwhile, and a new engine counts its requests from 1 again.
    if (!waiting.delete(request.id)) return;
    if (paths && Buffer.byteLength(JSON.stringify(paths)) > MAX_PATHS_BYTES) {
      console.error(`toasti: ${paths.length} files are too many to pick at once`);
      paths = null;
    }
    engine.send({ type: "answer", id: request.id, ...(paths?.length ? { paths } : {}) });
  }

  engine.onExit(() => waiting.clear());
  engine.onRequest((message) => {
    if (message.type === "file") void ask(message);
    else if (message.type !== "dismiss" || !waiting.delete(message.id)) for (const listener of listeners) listener(message);
  });
  return {
    ...engine,
    onRequest(listener) {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
  };
}
