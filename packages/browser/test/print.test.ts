import { describe, expect, test } from "bun:test";
import { parseEngineLine } from "../src/bridge/protocol.ts";
import { debugJob, defaultLayout, PDF_PRINTER, parsePrinterOptions, printDebugItems } from "../src/state/print.ts";

const OPTIONS = {
  type: "printerOptions",
  printer: "pdf",
  options: {
    copiesMax: 1,
    collate: { capable: false, default: false },
    color: { changeable: true, default: true },
    duplex: { modes: ["simplex", "sideways"], default: "simplex" },
    papers: [
      { name: "A4", vendor: "iso_a4_210x297mm", width: 210000, height: 297000, printable: { left: 0, top: 0, width: 210000, height: 297000 } },
      { name: "Letter", vendor: "na_letter_8.5x11in", width: 215900, height: 279400 },
      { name: "Broken", width: 1 },
    ],
    paper: "na_letter_8.5x11in",
    dpis: [{ x: 300, y: 300 }],
    dpi: { x: 300, y: 300 },
  },
};

describe("print messages", () => {
  test("printers, and none when CUPS has none", () => {
    expect(
      parseEngineLine(
        JSON.stringify({
          type: "printers",
          default: "Office",
          printers: [{ name: "Office", displayName: "Office laser", description: "2nd floor", default: true }, { name: "" }, { name: "Bare" }],
        }),
      ),
    ).toEqual({
      type: "printers",
      default: "Office",
      printers: [
        { name: "Office", displayName: "Office laser", description: "2nd floor", default: true },
        { name: "Bare", displayName: "Bare", description: "", default: false },
      ],
    });
    expect(parseEngineLine(JSON.stringify({ type: "printers", printers: [], default: "" }))).toEqual({ type: "printers", printers: [], default: "" });
  });

  test("a printer's options keep only what's whole", () => {
    const message = parseEngineLine(JSON.stringify(OPTIONS));
    expect(message?.type).toBe("printerOptions");
    const options = message?.type === "printerOptions" ? message.options : null;
    expect(options?.duplex.modes).toEqual(["simplex"]);
    expect(options?.papers.map((paper) => paper.vendor)).toEqual(["iso_a4_210x297mm", "na_letter_8.5x11in"]);
    // A paper without its printable area can take ink everywhere.
    expect(options?.papers[1]?.printable).toEqual({ left: 0, top: 0, width: 215900, height: 279400 });
    expect(parseEngineLine(JSON.stringify({ type: "printerOptions", printer: "Nope", error: "unavailable" }))).toEqual({
      type: "printerOptions",
      printer: "Nope",
      options: null,
    });
  });

  test("a preview's pages, or why there are none", () => {
    const png = "data:image/png;base64,iVBORw0KGgo=";
    expect(parseEngineLine(JSON.stringify({ type: "printPreview", tab: 4, request: 2, pageCount: 7, pages: [png, "data:text/html,<b>", 3] }))).toEqual({
      type: "printPreview",
      preview: { tab: 4, request: 2, pageCount: 7, pages: [png] },
    });
    expect(parseEngineLine(JSON.stringify({ type: "printPreview", tab: 4, request: 3, error: "Page range exceeds page count" }))).toEqual({
      type: "printPreview",
      preview: { tab: 4, request: 3, error: "Page range exceeds page count" },
    });
    expect(parseEngineLine(JSON.stringify({ type: "printPreview", tab: 4, pageCount: 1, pages: [] }))).toBeNull();
  });

  test("printed, and why not", () => {
    expect(parseEngineLine(JSON.stringify({ type: "printed", tab: 4, request: 6, printer: "pdf" }))).toEqual({
      type: "printed",
      printed: { tab: 4, request: 6, printer: "pdf" },
    });
    expect(parseEngineLine(JSON.stringify({ type: "printed", tab: 4, request: 7, printer: "Nope", error: "unavailable" }))).toEqual({
      type: "printed",
      printed: { tab: 4, request: 7, printer: "Nope", error: "unavailable" },
    });
  });
});

describe("print state", () => {
  test("the default layout is the printer's default paper, in its default color", () => {
    const options = parsePrinterOptions(OPTIONS);
    expect(options && defaultLayout(options, 400)).toEqual({ paper: { width: 215900, height: 279400 }, color: true, width: 400 });
  });

  test("the debug hook: a .pdf path saves, anything else is a printer", () => {
    expect(debugJob("/home/me/Toast.pdf")).toEqual({ printer: PDF_PRINTER, path: "/home/me/Toast.pdf" });
    expect(debugJob("Office")).toEqual({ printer: "Office" });
    expect(printDebugItems({ TOASTI_TRACE: "1", TOASTI_DEBUG_PRINT: "Office" }, true).map((item) => item.action)).toEqual([
      { type: "debugPrint", target: "Office" },
    ]);
    expect(printDebugItems({ TOASTI_DEBUG_PRINT: "Office" }, true)).toEqual([]);
    expect(printDebugItems({ TOASTI_TRACE: "1", TOASTI_DEBUG_PRINT: "Office" }, false)).toEqual([]);
  });
});
