import { describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { parseEngineLine } from "../src/bridge/protocol.ts";
import { chooserStart, filesIn, saveName } from "../src/state/folders.ts";

describe("Chrome's file dialogs", () => {
  test("a file request is read whole, its empty types left out", () => {
    const line = JSON.stringify({
      type: "file",
      id: 7,
      tab: 0,
      kind: "openMulti",
      title: "",
      path: "/home/x",
      accept: [{ extensions: ["png", "jpg"], description: "Images" }, { extensions: [] }, "junk"],
      allFiles: true,
    });
    expect(parseEngineLine(line)).toEqual({
      type: "file",
      id: 7,
      tab: 0,
      kind: "openMulti",
      title: "",
      path: "/home/x",
      accept: [{ extensions: ["png", "jpg"], description: "Images" }],
      allFiles: true,
    });
    expect(parseEngineLine(JSON.stringify({ type: "file", id: 1, tab: 0, kind: "delete" }))).toBeNull();
    const save = parseEngineLine(JSON.stringify({ type: "file", id: 2, tab: 3, kind: "save", path: "/home/x/Downloads/a.pdf" }));
    expect(save).toMatchObject({ kind: "save", accept: [], allFiles: false });
  });

  test("the chooser lists a folder's files of the types asked, hidden ones left out", () => {
    const dir = mkdtempSync(join(tmpdir(), "toasti-files-"));
    try {
      for (const name of ["b.PNG", "a.png", "notes.txt", ".hidden.png"]) writeFileSync(join(dir, name), "");
      mkdirSync(join(dir, "pictures.png"));
      expect(filesIn(dir, ["png"])).toEqual(["a.png", "b.PNG"]);
      expect(filesIn(dir, [".txt"])).toEqual(["notes.txt"]);
      expect(filesIn(dir, null)).toEqual(["a.png", "b.PNG", "notes.txt"]);
      expect(filesIn(join(dir, "gone"), null)).toEqual([]);
      // A save opens on its suggestion's folder with its name; a folder opens there; else home.
      expect(chooserStart(join(dir, "report.pdf"), "/home/x")).toEqual({ folder: dir, name: "report.pdf" });
      expect(chooserStart(dir, "/home/x")).toEqual({ folder: dir, name: "" });
      expect(chooserStart("report.pdf", "/home/x")).toEqual({ folder: "/home/x", name: "report.pdf" });
      expect(chooserStart("/nowhere/report.pdf", "/home/x")).toEqual({ folder: "/home/x", name: "report.pdf" });
      expect(chooserStart("", "/home/x")).toEqual({ folder: "/home/x", name: "" });
    } finally {
      rmSync(dir, { recursive: true });
    }
  });

  test("a name to save as is one part", () => {
    expect(saveName("  report.pdf ")).toBe("report.pdf");
    expect(saveName("")).toBeNull();
    expect(saveName("..")).toBeNull();
    expect(saveName("a/b.pdf")).toBeNull();
  });
});
