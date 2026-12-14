/**
 * A page's address without the tracking parameters sites and mail add to it
 * (History's "Copy clean link"): `utm_*` and the click ids of the big ad
 * networks. Everything else of the address is kept as it was.
 */
const TRACKING = /^(utm_[a-z_]+|fbclid|gclid|gclsrc|dclid|gbraid|wbraid|msclkid|mc_cid|mc_eid|igshid|yclid|_ga|_gl|ref_src|twclid|ttclid|li_fat_id)$/i;

export function cleanLink(url: string): string {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return url;
  }
  const kept = [...parsed.searchParams].filter(([name]) => !TRACKING.test(name));
  if (kept.length === [...parsed.searchParams].length) return url;
  parsed.search = new URLSearchParams(kept).toString();
  return parsed.toString();
}
