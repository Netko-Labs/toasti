/**
 * The site controls' data for a UI: Chrome's `site` and `siteData` answers, kept per tab
 * (`state/site.ts`). Ask with the `askSite` action; set with `setSitePermission` and `clearSite`,
 * after which Chrome answers again.
 */
import { useEffect, useState } from "react";
import { applySite, keepSites, type Sites } from "../state/site.ts";
import type { Engine } from "./engine.ts";

/** Every tab's site as Chrome last answered, forgetting tabs not in `open`. */
export function useSites(engine: Engine | null | undefined, open: ReadonlySet<string>): Sites {
  const [sites, setSites] = useState<Sites>(new Map());
  useEffect(() => engine?.onSite((message) => setSites((now) => applySite(now, message))), [engine]);
  useEffect(() => setSites((now) => keepSites(now, open)), [open]);
  return sites;
}
