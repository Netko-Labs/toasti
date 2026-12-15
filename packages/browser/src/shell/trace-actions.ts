/**
 * For trying the shell on real pages without a keyboard or a pointer (`TOASTI_TRACE=1` only):
 * `TOASTI_ACTIONS=<path>` names a file or a FIFO the shell reads actions from, one JSON action
 * a line (`{"type":"focusPane","by":1}`), each dispatched as if pressed, and logged. A line
 * `{"answer":{"id":3,"choice":"openLinkInGlance"}}` answers Chrome's request 3 as a press in it
 * would (a menu's item, a dialog's button). A line `{"key":"ctrl-shift-o"}` presses the key in
 * the window as the person would (the Metal host's simulated input, `setTraceKeys`): it goes where
 * the keyboard is, a page or the shell, and the shell logs what it did with each key it hears
 * (`traceKey`). Nothing is read without both variables.
 */
import { createReadStream, statSync } from "node:fs";
import { createInterface } from "node:readline";
import { useEffect } from "react";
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

let pressKey: ((keystroke: string) => void) | null = null;

/** How a traced `{"key":…}` line is pressed: the Metal host's simulated keystroke (`main.tsx`). */
export function setTraceKeys(press: (keystroke: string) => void): void {
  pressKey = press;
}

/** A line's key to press (`{"key":"ctrl-shift-o"}`, the host's keystroke text), or null. */
export function parseTraceKey(line: string): string | null {
  try {
    const value: unknown = JSON.parse(line);
    const key = typeof value === "object" && value !== null ? (value as { key?: unknown }).key : undefined;
    return typeof key === "string" && key !== "" ? key : null;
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
        const key = parseTraceKey(line.trim());
        if (key !== null) {
          console.error(`toasti: key pressed ${key}${pressKey ? "" : " (no host to press it)"}`);
          pressKey?.(key);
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
