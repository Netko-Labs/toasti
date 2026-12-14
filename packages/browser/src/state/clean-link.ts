/**
 * A clean link: the address without the trackers sites and mail add to it (`utm_…`, `fbclid`,
 * `gclid`, …), for "Copy clean link" in the address, the site controls and the menus. What the
 * page needs stays; only parameters known to track are dropped.
 */

/** Parameters that only track: dropped wherever they are. */
const TRACKERS = new Set([
  "fbclid",
  "gclid",
  "gclsrc",
  "dclid",
  "gbraid",
  "wbraid",
  "msclkid",
  "mc_cid",
  "mc_eid",
  "yclid",
  "twclid",
  "ttclid",
  "li_fat_id",
  "igshid",
  "_hsenc",
  "_hsmi",
  "mkt_tok",
  "oly_anon_id",
  "oly_enc_id",
  "vero_id",
  "rb_clickid",
  "s_cid",
  "ref_src",
  "ref_url",
  "srsltid",
]);

/** Prefixes of parameters that only track (`utm_source`, `pk_campaign`, …). */
const PREFIXES = ["utm_", "pk_", "mtm_", "hsa_"];

function tracks(name: string): boolean {
  const lower = name.toLowerCase();
  return TRACKERS.has(lower) || PREFIXES.some((prefix) => lower.startsWith(prefix));
}

/** `url` without its trackers; anything that isn't an http(s) address comes back as it was. */
export function cleanLink(url: string): string {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return url;
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return url;
  const names = [...new Set([...parsed.searchParams.keys()])];
  const drop = names.filter(tracks);
  if (drop.length === 0) return url;
  for (const name of drop) parsed.searchParams.delete(name);
  return parsed.toString();
}
