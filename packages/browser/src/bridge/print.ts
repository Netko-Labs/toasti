/**
 * Printing for a UI (`state/print.ts`, docs/bridge.md, "Printing"): the printers, what each can
 * do, the last preview of a tab and what became of the last job. `layOut` and `print` return the
 * request their answer carries; an answer to an older request is dropped. `debugPrint` is the
 * debug hook's run: the default paper, a preview, then the job.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  debugJob,
  defaultLayout,
  type PrinterInfo,
  type PrinterOptions,
  type Printed,
  type PrintJob,
  type PrintLayout,
  type PrintPreview,
} from "../state/print.ts";
import { engineId } from "../state/engine-tabs.ts";
import { activeTab } from "../state/reduce.ts";
import type { BrowserState } from "../state/types.ts";
import type { Engine } from "./engine.ts";
import type { LibraryMessage } from "./protocol.ts";

export interface PrintState {
  printers: PrinterInfo[] | null;
  /** By printer name; null when Chrome couldn't ask it. */
  options: Record<string, PrinterOptions | null>;
  preview: PrintPreview | null;
  printed: Printed | null;
}

export interface Print extends PrintState {
  available: boolean;
  refreshPrinters(): void;
  loadOptions(printer: string): void;
  /** Lays `tab` out; its answer becomes `preview`. */
  layOut(tab: number, layout: PrintLayout): number;
  print(tab: number, job: PrintJob): number;
}

export function usePrint(engine: Engine | null | undefined): Print {
  const [state, setState] = useState<PrintState>({ printers: null, options: {}, preview: null, printed: null });
  const request = useRef(0);
  const latest = useRef({ preview: 0, print: 0 });
  useEffect(
    () =>
      engine?.onLibrary((message) => {
        if (message.type === "printers") setState((now) => ({ ...now, printers: message.printers }));
        else if (message.type === "printerOptions")
          setState((now) => ({ ...now, options: { ...now.options, [message.printer]: message.options } }));
        else if (message.type === "printPreview" && message.preview.request === latest.current.preview)
          setState((now) => ({ ...now, preview: message.preview }));
        else if (message.type === "printed" && message.printed.request === latest.current.print)
          setState((now) => ({ ...now, printed: message.printed }));
      }),
    [engine],
  );
  const available = engine?.features().has("print") === true;
  const refreshPrinters = useCallback(() => {
    if (available) engine?.send({ type: "printers" });
  }, [engine, available]);
  const loadOptions = useCallback(
    (printer: string) => {
      if (available && printer) engine?.send({ type: "printerOptions", printer });
    },
    [engine, available],
  );
  const layOut = useCallback(
    (tab: number, layout: PrintLayout) => {
      const id = ++request.current;
      latest.current.preview = id;
      if (available) engine?.send({ type: "printPreview", tab, request: id, ...layout });
      return id;
    },
    [engine, available],
  );
  const print = useCallback(
    (tab: number, job: PrintJob) => {
      const id = ++request.current;
      latest.current.print = id;
      if (available) engine?.send({ type: "print", tab, request: id, ...job });
      return id;
    },
    [engine, available],
  );
  return useMemo(
    () => ({ ...state, available, refreshPrinters, loadOptions, layOut, print }),
    [state, available, refreshPrinters, loadOptions, layOut, print],
  );
}

/** The first library message `pick` takes, or null after `ms`. */
function next<T>(engine: Engine, pick: (message: LibraryMessage) => T | null, ms: number): Promise<T | null> {
  return new Promise((resolve) => {
    const stop = engine.onLibrary((message) => {
      const value = pick(message);
      if (value === null) return;
      stop();
      clearTimeout(timer);
      resolve(value);
    });
    const timer = setTimeout(() => {
      stop();
      resolve(null);
    }, ms);
  });
}

let debugRequest = 1_000_000;

/** `debugPrint` on the shown tab, from the command bar's debug item. */
export function debugPrintShown(engine: Engine, state: BrowserState, target: string): void {
  const tab = activeTab(state);
  const id = tab ? engineId(tab.id) : null;
  if (id !== null)
    void debugPrint(engine, id, target).then((printed) => {
      if (process.env.TOASTI_TRACE === "1") console.error(`toasti: debug print to ${target}: ${printed ? (printed.error ?? "done") : "no answer"}`);
    });
}

/**
 * The debug hook's run on `tab` (Chrome's id): `target`'s options, the page laid out on its
 * default paper, then printed there (or saved, for a `.pdf` path). Each step is in the trace.
 */
export async function debugPrint(engine: Engine, tab: number, target: string): Promise<Printed | null> {
  if (!engine.features().has("print")) return null;
  const job = debugJob(target);
  const options = next(engine, (m) => (m.type === "printerOptions" && m.printer === job.printer ? m : null), 10_000);
  engine.send({ type: "printerOptions", printer: job.printer });
  const offered = (await options)?.options;
  const layout = offered ? defaultLayout(offered) : null;
  if (!layout) return null;
  const request = ++debugRequest;
  const preview = next(engine, (m) => (m.type === "printPreview" && m.preview.request === request ? m.preview : null), 60_000);
  engine.send({ type: "printPreview", tab, request, ...layout });
  const laid = await preview;
  if (!laid || "error" in laid) return null;
  const printing = ++debugRequest;
  const printed = next(engine, (m) => (m.type === "printed" && m.printed.request === printing ? m.printed : null), 60_000);
  engine.send({ type: "print", tab, request: printing, ...job });
  return printed;
}
