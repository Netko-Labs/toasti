/** What of another browser's things this engine can hold (`hello.features`, docs/bridge.md). */
import type { Imported } from "./types.ts";

/** The person's data without what `features` can't keep. The stub (null) shows everything. */
export function keptBy(features: ReadonlySet<string> | null, data: Imported): { data: Imported; left: string | null } {
  if (!features) return { data, left: null };
  const hasNoBookmarks = !features.has("bookmarks") && data.bookmarks.length > 0;
  const hasNoHistory = !features.has("historyImport") && (data.historyPages?.length ?? 0) > 0;
  const left = [hasNoBookmarks ? "bookmarks" : "", hasNoHistory ? "history" : ""].filter(Boolean).join(" and ");
  return {
    data: { ...data, ...(hasNoBookmarks ? { bookmarks: [] } : {}), ...(hasNoHistory ? { history: 0, historyPages: [] } : {}) },
    left: left || null,
  };
}
