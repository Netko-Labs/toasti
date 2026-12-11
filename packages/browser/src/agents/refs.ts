/**
 * A tab's element numbers for agents. The page side numbers its document's
 * elements and marks them in what it reads (page/refs.ts); here each
 * (document, number) gets the tab's own number, the same every time it is
 * read, so a number read stays good for a click. A number from a document
 * that has gone is refused, never sent to the new page, where the same
 * local number would name something else.
 */
import { renumber } from "./page/refs.ts";

export interface PageReply {
  ok: boolean;
  refused?: boolean;
  error?: string;
  [key: string]: unknown;
}

export class RefMap {
  #next = 1;
  #byKey = new Map<string, number>();
  #byRef = new Map<number, { doc: string; local: number }>();

  /** The reader's text with each marked local number written as the tab's. */
  number(doc: string, text: string): string {
    return renumber(text, (local) => {
      const key = `${doc}/${local}`;
      let ref = this.#byKey.get(key);
      if (ref === undefined) {
        ref = this.#next++;
        this.#byKey.set(key, ref);
        this.#byRef.set(ref, { doc, local });
      }
      return ref;
    });
  }

  /** Where a tab's number points; null for one never read. */
  target(ref: number): { doc: string; local: number } | null {
    return this.#byRef.get(ref) ?? null;
  }
}
