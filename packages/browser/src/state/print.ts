/**
 * Printing, the engine half (docs/bridge.md, "Printing"): the printers Chrome knows and what
 * each can do, a tab laid out for paper with its pages as images, and that layout printed or
 * saved as a PDF. There is no print sheet yet; the debug hook (`printDebugItems`) drives it from
 * the command bar. Sizes are in microns. Pure.
 */
import type { CommandItem } from "./commands.ts";

/** The debug hook's action (`printDebugItems`); the shell runs it (`bridge/print.ts`). */
export type PrintAction = { type: "debugPrint"; target: string };

/** "Save as PDF": always there, whatever printers there are. */
export const PDF_PRINTER = "pdf";

export interface PrinterInfo {
  /** Chrome's (CUPS') name for it, which the commands take. */
  name: string;
  displayName: string;
  description: string;
  default: boolean;
}

export interface Paper {
  name: string;
  /** The printer's name for it (`iso_a4_210x297mm`), which `print` takes. */
  vendor: string;
  width: number;
  height: number;
  /** Where the printer can put ink, from the paper's top left. */
  printable: { left: number; top: number; width: number; height: number };
}

export type Duplex = "simplex" | "long" | "short";

/** What a printer can do, and its defaults. */
export interface PrinterOptions {
  copiesMax: number;
  collate: { capable: boolean; default: boolean };
  color: { changeable: boolean; default: boolean };
  duplex: { modes: Duplex[]; default: Duplex | "" };
  papers: Paper[];
  /** The default paper's `vendor`. */
  paper: string;
  dpis: { x: number; y: number }[];
  dpi: { x: number; y: number };
}

/** How a page is laid out on paper, as `printPreview` takes it. */
export interface PrintLayout {
  /** The paper, portrait. */
  paper: { width: number; height: number };
  landscape?: boolean;
  /** Chrome's default (about 1 cm), none, or each side. */
  margins?: "default" | "none" | { top: number; right: number; bottom: number; left: number };
  /** Percent, 10 to 200. */
  scale?: number;
  backgrounds?: boolean;
  headerFooter?: boolean;
  /** "1-3, 5"; empty or left out for every page. */
  pages?: string;
  color?: boolean;
  /** A preview page's width in pixels, 50 to 1200 (300 if left out); the height follows. */
  width?: number;
}

/** How the last preview is printed, as `print` takes it. */
export interface PrintJob {
  printer: string;
  /** For `PDF_PRINTER`: where to save it (absolute, ending in .pdf). */
  path?: string;
  copies?: number;
  collate?: boolean;
  color?: boolean;
  duplex?: Duplex;
  /** The printer's `vendor` name for the paper; left out: the one the preview was laid out on. */
  paper?: string;
  /** Dots an inch across; left out: the printer's default. */
  dpi?: number;
}

export type PrintPreview =
  | { tab: number; request: number; pageCount: number; pages: string[] }
  | { tab: number; request: number; error: string };

export interface Printed {
  tab: number;
  request: number;
  printer: string;
  /** Why it wasn't printed: `noPreview`, `unavailable`, `writeFailed`, or Chrome's words. */
  error?: string;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

const num = (value: unknown): value is number => typeof value === "number" && Number.isFinite(value);

export function parsePrinters(value: Record<string, unknown>): PrinterInfo[] | null {
  if (!Array.isArray(value.printers)) return null;
  return value.printers.flatMap((printer): PrinterInfo[] =>
    isRecord(printer) && typeof printer.name === "string" && printer.name !== ""
      ? [
          {
            name: printer.name,
            displayName: typeof printer.displayName === "string" && printer.displayName ? printer.displayName : printer.name,
            description: typeof printer.description === "string" ? printer.description : "",
            default: printer.default === true,
          },
        ]
      : [],
  );
}

const DUPLEX: readonly string[] = ["simplex", "long", "short"];

function size(value: unknown): { x: number; y: number } | null {
  return isRecord(value) && num(value.x) && num(value.y) ? { x: value.x, y: value.y } : null;
}

/** A printer's options, or null when Chrome couldn't ask it (`error`). */
export function parsePrinterOptions(value: Record<string, unknown>): PrinterOptions | null {
  const o = value.options;
  if (!isRecord(o) || !isRecord(o.collate) || !isRecord(o.color) || !isRecord(o.duplex) || !Array.isArray(o.papers)) return null;
  const papers = o.papers.flatMap((paper): Paper[] => {
    if (!isRecord(paper) || typeof paper.vendor !== "string" || !num(paper.width) || !num(paper.height)) return [];
    const p = isRecord(paper.printable) ? paper.printable : {};
    return [
      {
        name: typeof paper.name === "string" && paper.name ? paper.name : paper.vendor,
        vendor: paper.vendor,
        width: paper.width,
        height: paper.height,
        printable:
          num(p.left) && num(p.top) && num(p.width) && num(p.height)
            ? { left: p.left, top: p.top, width: p.width, height: p.height }
            : { left: 0, top: 0, width: paper.width, height: paper.height },
      },
    ];
  });
  const modes = Array.isArray(o.duplex.modes) ? o.duplex.modes.filter((m): m is Duplex => DUPLEX.includes(m as string)) : [];
  return {
    copiesMax: num(o.copiesMax) && o.copiesMax >= 1 ? o.copiesMax : 1,
    collate: { capable: o.collate.capable === true, default: o.collate.default === true },
    color: { changeable: o.color.changeable === true, default: o.color.default !== false },
    duplex: { modes, default: DUPLEX.includes(o.duplex.default as string) ? (o.duplex.default as Duplex) : "" },
    papers,
    paper: typeof o.paper === "string" ? o.paper : (papers[0]?.vendor ?? ""),
    dpis: Array.isArray(o.dpis) ? o.dpis.flatMap((d) => size(d) ?? []) : [],
    dpi: size(o.dpi) ?? { x: 300, y: 300 },
  };
}

export function parsePrintPreview(value: Record<string, unknown>): PrintPreview | null {
  if (!num(value.tab) || !num(value.request)) return null;
  if (typeof value.error === "string") return { tab: value.tab, request: value.request, error: value.error };
  if (!num(value.pageCount) || !Array.isArray(value.pages)) return null;
  const pages = value.pages.filter((page): page is string => typeof page === "string" && page.startsWith("data:image/png;base64,"));
  return { tab: value.tab, request: value.request, pageCount: value.pageCount, pages };
}

export function parsePrinted(value: Record<string, unknown>): Printed | null {
  if (!num(value.tab) || !num(value.request) || typeof value.printer !== "string") return null;
  return {
    tab: value.tab,
    request: value.request,
    printer: value.printer,
    ...(typeof value.error === "string" ? { error: value.error } : {}),
  };
}

/** The paper a printer starts on: its default, or its first. */
export function defaultPaper(options: PrinterOptions): Paper | null {
  return options.papers.find((paper) => paper.vendor === options.paper) ?? options.papers[0] ?? null;
}

/** A layout on `options`' default paper, in its default color. */
export function defaultLayout(options: PrinterOptions, width?: number): PrintLayout | null {
  const paper = defaultPaper(options);
  if (!paper) return null;
  return { paper: { width: paper.width, height: paper.height }, color: options.color.default, ...(width ? { width } : {}) };
}

/**
 * The debug hook, from the command bar: with TOASTI_TRACE=1 and TOASTI_DEBUG_PRINT set to an
 * absolute `.pdf` path (saved there) or a printer's name, it lays out the shown page on that
 * printer's default paper and prints it; the trace shows each step.
 */
export function printDebugItems(env: Record<string, string | undefined>, engine: boolean): CommandItem[] {
  const target = env.TOASTI_DEBUG_PRINT;
  if (env.TOASTI_TRACE !== "1" || !target || !engine) return [];
  return [{ id: "debugPrint", group: "Actions", label: `Debug: print this page to ${target}`, action: { type: "debugPrint", target } }];
}

/** The job `printDebugItems`' target makes. */
export function debugJob(target: string): PrintJob {
  return target.startsWith("/") && target.endsWith(".pdf") ? { printer: PDF_PRINTER, path: target } : { printer: target };
}
