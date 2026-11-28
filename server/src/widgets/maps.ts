import { cached, upstream, type Cached } from "../cache.js";
import { getPlacement } from "../db.js";

const MAP_TTL = 24 * 60 * 60 * 1000;
const MAP_TIMEOUT = 30_000;
const MAX_BYTES = 40 * 1024 * 1024;
const ALLOWED_HOSTS = new Set(["ncwildlife.gov", "www.ncwildlife.gov", "ncwildlife.org", "www.ncwildlife.org"]);

interface MapItem {
  id?: string;
  url?: string;
}

/**
 * Fetches (and caches) one gameland's official PDF map. The URL comes from the
 * placement's stored settings — never from the request — and must be https on
 * an NCWRC host, so this can't be used to fetch arbitrary resources.
 */
export async function getMapPdf(placementId: number, landId: string): Promise<Cached<Buffer>> {
  const placement = getPlacement(placementId);
  if (!placement || placement.widget !== "maps") throw new Error("Unknown maps placement");
  const items = (placement.settings.maps ?? []) as MapItem[];
  const item = items.find((m) => m.id === landId);
  if (!item || typeof item.url !== "string") throw new Error("Unknown map");

  let url: URL;
  try {
    url = new URL(item.url);
  } catch {
    throw new Error("Invalid map url");
  }
  if (url.protocol !== "https:" || !ALLOWED_HOSTS.has(url.hostname)) throw new Error("Invalid map host");

  // Keyed by URL (not placement) so lands sharing one PDF share one cache entry.
  return cached(`map:${url.href}`, MAP_TTL, async () => {
    const res = await upstream(url.href, MAP_TIMEOUT);
    const buf = Buffer.from(await res.arrayBuffer());
    if (buf.length > MAX_BYTES) throw new Error("Map too large");
    if (buf.subarray(0, 4).toString("latin1") !== "%PDF") throw new Error("Upstream did not return a PDF");
    return buf;
  });
}
