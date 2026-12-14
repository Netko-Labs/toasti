/**
 * A page's address without the tracking parameters sites and mail add to it
 * (History's "Copy clean link", the address's copy-link button, the site controls): `utm_*` and the click ids of the big ad
 * networks. Everything else of the address is kept as it was.
 */
const TRACKING =
  /^(utm_[a-z_]+|pk_[a-z_]+|mtm_[a-z_]+|hsa_[a-z_]+|fbclid|gclid|gclsrc|dclid|gbraid|wbraid|msclkid|mc_cid|mc_eid|igshid|yclid|_ga|_gl|_hsenc|_hsmi|mkt_tok|oly_anon_id|oly_enc_id|vero_id|rb_clickid|s_cid|ref_src|ref_url|srsltid|twclid|ttclid|li_fat_id)$/i;

export function cleanLink(url: string): string {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return url;
  }
  // Only a web page's address: anything else (a file, `toasti:`, `view-source:`) comes back as it was.
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return url;
  // The kept parameters stay as they were written: only the trackers' parts go.
  const parts = parsed.search.slice(1).split("&").filter((part) => part !== "");
  const kept = parts.filter((part) => !TRACKING.test(paramName(part)));
  if (kept.length === parts.length) return url;
  parsed.search = kept.length > 0 ? `?${kept.join("&")}` : "";
  return parsed.toString();
}

function paramName(part: string): string {
  const name = part.split("=")[0] ?? "";
  try {
    return decodeURIComponent(name.replace(/\+/g, " "));
  } catch {
    return name;
  }
}
