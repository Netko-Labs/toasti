/**
 * What runs in a page for agents: Dashi's reader (node.ts, read.ts, dom.ts,
 * copied from dashiOS's browser extension, MIT) in Toasti's isolated world
 * (`Page.createIsolatedWorld`, "toasti"), which sees the page's DOM and
 * not its scripts. The host bundles this file (script.ts) and evaluates it
 * in that world; it installs `globalThis.__toasti` once per document, so
 * element numbers last as long as the document does.
 *
 * Clicks and keys are trusted input from the host (CDP's `Input` domain);
 * here are only what needs the DOM: reading, an element's box, focusing a
 * field, choosing an option, scrolling and watching for text.
 */
import { isField, roleOf, secrecyOf } from "./node.ts";
import { describeElement, readFrame } from "./read.ts";
import { adoptRedrawn, DOC, DomNode, deepActive, elementOf, noteFresh, refOf, watchPasswordFields } from "./dom.ts";
import { marker } from "./refs.ts";

export type PageRequest =
  | { op: "read"; mode?: "all" | "main" }
  | { op: "box"; doc: string; ref: number }
  | { op: "focus"; doc: string; ref: number; clear: boolean }
  | { op: "describe"; doc: string; ref: number }
  | { op: "select"; doc: string; ref: number; value: string }
  | { op: "scroll"; doc?: string; ref?: number; direction: "up" | "down" | "top" | "bottom"; pages: number; to?: number }
  | { op: "wait"; text: string; gone: boolean; timeoutMs: number }
  | { op: "focused" };

class Refusal extends Error {}

const QUIET_MS = 150;
const SETTLE_MAX_MS = 1500;

function settle(): Promise<void> {
  return new Promise((resolve) => {
    const start = () => {
      let timer = setTimeout(done, QUIET_MS);
      const cap = setTimeout(done, SETTLE_MAX_MS);
      const observer = new MutationObserver(() => {
        clearTimeout(timer);
        timer = setTimeout(done, QUIET_MS);
      });
      observer.observe(document, { subtree: true, childList: true, characterData: true, attributes: true });
      function done() {
        clearTimeout(timer);
        clearTimeout(cap);
        observer.disconnect();
        resolve();
      }
    };
    if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start, { once: true });
    else start();
  });
}

function target(doc: string, ref: number): Element {
  if (doc !== DOC) throw new Refusal("That number is from a page that has gone; read_page again.");
  const element = elementOf(ref);
  if (!element) throw new Refusal("That element is no longer on the page; read_page again.");
  return element;
}

const describe = (element: Element): string => {
  const node = new DomNode(element);
  return describeElement(node, roleOf(node) ?? "clickable");
};

function box(element: Element): Record<string, unknown> {
  const rect = () => element.getBoundingClientRect();
  let r = rect();
  const inView = r.bottom > 0 && r.right > 0 && r.top < innerHeight && r.left < innerWidth;
  if (!inView || r.width === 0) {
    element.scrollIntoView({ block: "center", inline: "center", behavior: "instant" as ScrollBehavior });
    r = rect();
  }
  const x = r.left + Math.min(r.width / 2, Math.max(r.width - 1, 0));
  const y = r.top + Math.min(r.height / 2, Math.max(r.height - 1, 0));
  const hit = document.elementFromPoint(x, y);
  const covered = hit !== null && hit !== element && !element.contains(hit) && !hit.contains(element);
  return {
    x,
    y,
    width: r.width,
    height: r.height,
    described: describe(element),
    covered: covered ? describe(hit) : null,
    secret: secrecyOf(new DomNode(element)) !== null,
  };
}

function textShown(text: string): boolean {
  return (document.body?.innerText ?? "").toLowerCase().includes(text.toLowerCase());
}

async function handle(request: PageRequest): Promise<Record<string, unknown>> {
  switch (request.op) {
    case "read": {
      await settle();
      const main = request.mode === "main" ? document.querySelector("main, [role=main]") : null;
      const root = new DomNode(main ?? document);
      const origin = location.origin === "null" ? null : location.origin;
      noteFresh();
      const { text, truncated } = readFrame(root, (node) => refOf((node as DomNode).node), undefined, origin);
      return { doc: DOC, text: adoptRedrawn(text, marker), truncated, title: document.title, url: location.href };
    }
    case "box":
      return box(target(request.doc, request.ref));
    case "describe":
      return { described: describe(target(request.doc, request.ref)) };
    case "focus": {
      const element = target(request.doc, request.ref);
      const node = new DomNode(element);
      const secrecy = secrecyOf(node);
      if (secrecy) throw new Refusal(`That is a ${secrecy} field: Toasti fills those itself, never an agent.`);
      if (!isField(node)) throw new Refusal(`That is not a field you can type in: ${describe(element)}.`);
      element.scrollIntoView({ block: "center", behavior: "instant" as ScrollBehavior });
      (element as HTMLElement).focus();
      if (request.clear) {
        if (element instanceof HTMLInputElement || element instanceof HTMLTextAreaElement) element.select();
        else {
          const range = document.createRange();
          range.selectNodeContents(element);
          const selection = getSelection();
          selection?.removeAllRanges();
          selection?.addRange(range);
        }
      }
      return { focused: deepActive() === element };
    }
    case "select": {
      const element = target(request.doc, request.ref);
      if (!(element instanceof HTMLSelectElement)) throw new Refusal(`That is not a list to choose from: ${describe(element)}.`);
      const wanted = request.value.trim().toLowerCase();
      const option = [...element.options].find(
        (o) => o.value === request.value || (o.label || o.text).trim().toLowerCase() === wanted,
      );
      if (!option) {
        const shown = [...element.options].map((o) => JSON.stringify(o.label || o.text)).join(", ");
        throw new Refusal(`No option ${JSON.stringify(request.value)}; it has ${shown}.`);
      }
      element.value = option.value;
      element.dispatchEvent(new Event("input", { bubbles: true }));
      element.dispatchEvent(new Event("change", { bubbles: true }));
      return { described: describe(element) };
    }
    case "scroll": {
      if (request.ref !== undefined && request.doc !== undefined) {
        const element = target(request.doc, request.ref);
        element.scrollIntoView({ block: "center", behavior: "instant" as ScrollBehavior });
        return { described: describe(element) };
      }
      const page = document.scrollingElement ?? document.documentElement;
      const by = innerHeight * 0.85 * request.pages;
      if (request.to !== undefined) page.scrollTop = request.to;
      else if (request.direction === "top") page.scrollTop = 0;
      else if (request.direction === "bottom") page.scrollTop = page.scrollHeight;
      else page.scrollTop += request.direction === "up" ? -by : by;
      await settle();
      const atEnd = Math.ceil(page.scrollTop + innerHeight) >= page.scrollHeight;
      return { top: Math.round(page.scrollTop), height: page.scrollHeight, atTop: page.scrollTop <= 0, atEnd };
    }
    case "wait": {
      const met = () => textShown(request.text) !== request.gone;
      if (met()) return { met: true };
      return await new Promise((resolve) => {
        const observer = new MutationObserver(() => {
          if (!met()) return;
          observer.disconnect();
          clearTimeout(timer);
          resolve({ met: true });
        });
        observer.observe(document, { subtree: true, childList: true, characterData: true });
        const timer = setTimeout(() => {
          observer.disconnect();
          resolve({ met: false });
        }, request.timeoutMs);
      });
    }
    case "focused": {
      const element = deepActive();
      return { described: element && element !== document.body ? describe(element) : null };
    }
  }
}

declare global {
  var __toasti: { handle(request: PageRequest): Promise<Record<string, unknown>> } | undefined;
}

if (!globalThis.__toasti) {
  watchPasswordFields();
  globalThis.__toasti = {
    handle: (request) =>
      handle(request).then(
        (result) => ({ ok: true, ...result }),
        (error: unknown) => ({ ok: false, refused: error instanceof Refusal, error: error instanceof Error ? error.message : String(error) }),
      ),
  };
}
