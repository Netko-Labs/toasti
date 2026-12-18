/**
 * For trying the shell on real pages without a keyboard or a pointer (`TOASTI_TRACE=1` only):
 * `TOASTI_ACTIONS=<path>` names a file or a FIFO the shell reads actions from, one JSON action
 * a line (`{"type":"focusPane","by":1}`), each dispatched as if pressed, and logged. A line
 * `{"answer":{"id":3,"choice":"openLinkInGlance"}}` answers Chrome's request 3 as a press in it
 * would (a menu's item, a dialog's button). A line `{"sim":{"kind":"key","keystroke":"ctrl-shift-o"}}`
 * (or `{"kind":"click","x":600,"y":300}`) is input in the window as the person's would be (the
 * Metal host's simulated input, mirin's `SimCommand`, `setTraceSim`): a key goes where the
 * keyboard is, a page or the shell, and the shell logs what it did with each key it hears
 * (`traceKey`). Nothing is read without both variables.
 */
import { createReadStream, statSync } from "node:fs";
import { createInterface } from "node:readline";
import { useEffect } from "react";
import type { SimCommand } from "@mirinjs/metal";
import type { Answer } from "../bridge/protocol.ts";
import type { Action } from "../state/types.ts";

/** The path to read actions from, when tracing asks for one. */
export function traceActionsPath(env: Record<string, string | undefined>): string | null {
  return env.TOASTI_TRACE === "1" && env.TOASTI_ACTIONS ? env.TOASTI_ACTIONS : null;
}

/** A line as an action, or null when it isn't one (an object with a `type`). */
export function parseTraceAction(line: string): Action | null {
  try {
    const value: unknown = JSON.parse(line);
    return typeof value === "object" && value !== null && typeof (value as { type?: unknown }).type === "string" ? (value as Action) : null;
  } catch {
    return null;
  }
}

let simulate: ((command: SimCommand) => void) | null = null;

/** Where a traced `{"sim":…}` line goes: the Metal host's simulated input (`main.tsx`). */
export function setTraceSim(send: (command: SimCommand) => void): void {
  simulate = send;
}

/** A line's simulated input (`{"sim":{"kind":"key","keystroke":"ctrl-shift-o"}}`), or null. */
export function parseTraceSim(line: string): SimCommand | null {
  try {
    const value: unknown = JSON.parse(line);
    const sim = typeof value === "object" && value !== null ? (value as { sim?: unknown }).sim : undefined;
    return typeof sim === "object" && sim !== null && typeof (sim as { kind?: unknown }).kind === "string" ? (sim as SimCommand) : null;
  } catch {
    return null;
  }
}

/** With `TOASTI_TRACE=1`, a key the shell heard and what it did with it. */
export function traceKey(key: { key: string; ctrl: boolean; alt: boolean; shift: boolean; meta: boolean }, did: unknown): void {
  if (process.env.TOASTI_TRACE !== "1") return;
  const chord = [key.meta ? "super" : "", key.ctrl ? "ctrl" : "", key.alt ? "alt" : "", key.shift ? "shift" : "", key.key].filter(Boolean).join("+");
  console.error(`toasti: key heard ${chord} → ${did === null || did === undefined ? "nothing" : JSON.stringify(did)}`);
}

/** A line's answer to one of Chrome's requests (`{"answer":{"id":…}}`), or null. */
export function parseTraceAnswer(line: string): Answer | null {
  try {
    const value: unknown = JSON.parse(line);
    const answer = typeof value === "object" && value !== null ? (value as { answer?: unknown }).answer : undefined;
    return typeof answer === "object" && answer !== null && typeof (answer as { id?: unknown }).id === "number" ? (answer as Answer) : null;
  } catch {
    return null;
  }
}

export function useTraceActions(dispatch: (action: Action) => void, answer?: (answer: Answer) => void): void {
  useEffect(() => {
    const path = traceActionsPath(process.env);
    if (path === null) return;
    // A FIFO ends each time its writer closes it: it is opened again for the next one. A file is read once.
    let fifo = false;
    try {
      fifo = statSync(path).isFIFO();
    } catch {
      return;
    }
    let stopped = false;
    let lines: ReturnType<typeof createInterface> | null = null;
    const open = (): void => {
      if (stopped) return;
      lines = createInterface({ input: createReadStream(path) });
      lines.on("line", (line) => {
        const sim = parseTraceSim(line.trim());
        if (sim !== null) {
          console.error(`toasti: sim → ${JSON.stringify(sim)}${simulate ? "" : " (no host to take it)"}`);
          simulate?.(sim);
          return;
        }
        const reply = parseTraceAnswer(line.trim());
        if (reply && answer) {
          console.error(`toasti: answer ← ${JSON.stringify(reply)}`);
          answer(reply);
          return;
        }
        const action = parseTraceAction(line.trim());
        console.error(`toasti: action ← ${action ? JSON.stringify(action) : `(not an action) ${line}`}`);
        if (action) dispatch(action);
      });
      lines.on("close", () => {
        if (fifo) setTimeout(open, 100);
      });
    };
    open();
    return () => {
      stopped = true;
      lines?.close();
    };
  }, [dispatch, answer]);
}

/** With `TOASTI_TRACE=1`, logs `value` each time it changes (`toasti: <name> = …`): the split, the page with the keys. */
export function useTraceValue(name: string, value: unknown): void {
  const json = JSON.stringify(value) ?? "undefined";
  useEffect(() => {
    if (process.env.TOASTI_TRACE === "1") console.error(`toasti: ${name} = ${json}`);
  }, [name, json]);
}
