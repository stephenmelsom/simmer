import { XMLParser } from "fast-xml-parser";
import { cached, upstream, type Cached } from "../cache.js";
import { getPlacement } from "../db.js";
import { distanceNm } from "./metar.js";
import { bandOf } from "./pota.js";

const PSK_URL = "https://retrieve.pskreporter.info/query";
// PSK Reporter asks clients not to query more often than every five minutes.
const PSK_TTL = 5 * 60 * 1000;
const MAX_FARTHEST = 8;
// Loose on purpose (portable suffixes like W1AW/P, prefixes like VE3/W1AW): letters, a digit, slashes.
const CALLSIGN_RE = /^(?=.*\d)(?=.*[A-Z])[A-Z0-9/]{3,15}$/;

export interface PskSpot {
  receiver: string;
  locator: string | null;
  where: string | null; // receiverRegion, else DXCC name
  distanceKm: number | null;
  band: string;
  mode: string;
  snr: number | null;
  time: string; // ISO, UTC
}

export interface PskBand {
  band: string;
  count: number;
  maxKm: number | null;
}

export interface PskReport {
  callsign: string;
  windowMinutes: number;
  count: number;
  receivers: number;
  bands: PskBand[];
  farthest: PskSpot[];
}

const parser = new XMLParser({ ignoreAttributes: false, attributeNamePrefix: "", htmlEntities: true });

/** Maidenhead locator (4–8 chars) → centre of the square, or null when malformed. */
export function gridToLatLon(grid: string): { lat: number; lon: number } | null {
  const g = grid.trim().toUpperCase();
  if (!/^[A-R]{2}[0-9]{2}([A-X]{2}([0-9]{2})?)?$/.test(g)) return null;
  let lon = (g.charCodeAt(0) - 65) * 20 - 180;
  let lat = (g.charCodeAt(1) - 65) * 10 - 90;
  lon += Number(g[2]) * 2;
  lat += Number(g[3]);
  let w = 2;
  let h = 1;
  if (g.length >= 6) {
    w = 2 / 24;
    h = 1 / 24;
    lon += (g.charCodeAt(4) - 65) * w;
    lat += (g.charCodeAt(5) - 65) * h;
  }
  if (g.length === 8) {
    w /= 10;
    h /= 10;
    lon += Number(g[6]) * w;
    lat += Number(g[7]) * h;
  }
  return { lat: lat + h / 2, lon: lon + w / 2 };
}

function asList<T>(v: T | T[] | undefined): T[] {
  return Array.isArray(v) ? v : v ? [v] : [];
}

export function clampWindow(raw: unknown): number {
  const n = Number(raw);
  return Number.isFinite(n) ? Math.min(1440, Math.max(15, Math.round(n))) : 60;
}

/**
 * Who heard the configured callsign recently. The callsign comes from the stored
 * placement settings, never the request, so this can't be pointed at arbitrary calls.
 */
export async function getPskReports(placementId: number): Promise<Cached<PskReport>> {
  const placement = getPlacement(placementId);
  if (!placement || placement.widget !== "pskreporter") throw new Error("Unknown pskreporter placement");
  const call = String(placement.settings.callsign ?? "").trim().toUpperCase();
  if (!call) throw new Error("No callsign configured");
  if (!CALLSIGN_RE.test(call)) throw new Error(`Invalid callsign: ${call}`);
  const windowMinutes = clampWindow(placement.settings.window_minutes);
  const home =
    Number.isFinite(Number(placement.settings.lat)) && Number.isFinite(Number(placement.settings.lon)) &&
    placement.settings.lat !== undefined && placement.settings.lon !== undefined
      ? { lat: Number(placement.settings.lat), lon: Number(placement.settings.lon) }
      : null;

  return cached(`psk:${call}:${windowMinutes}`, PSK_TTL, async () => {
    const url = `${PSK_URL}?senderCallsign=${encodeURIComponent(call)}&flowStartSeconds=-${windowMinutes * 60}&rronly=1`;
    // The query endpoint can be slow when the network is busy.
    const xml = await (await upstream(url, 30_000)).text();
    const doc = parser.parse(xml);
    if (!doc?.receptionReports) throw new Error("Unexpected PSK Reporter response");
    const rows = asList<any>(doc.receptionReports.receptionReport);

    const spots: PskSpot[] = rows.map((r) => {
      const locator = typeof r.receiverLocator === "string" && r.receiverLocator ? r.receiverLocator : null;
      const rx = locator ? gridToLatLon(locator) : null;
      // Prefer the sender locator the station itself reported; fall back to the widget's lat/lon.
      const tx = (typeof r.senderLocator === "string" && gridToLatLon(r.senderLocator)) || home;
      const hz = Number(r.frequency);
      return {
        receiver: String(r.receiverCallsign ?? "?"),
        locator,
        where: (r.receiverRegion || r.receiverDXCC || null) as string | null,
        distanceKm: rx && tx ? Math.round(distanceNm(tx.lat, tx.lon, rx.lat, rx.lon) * 1.852) : null,
        band: Number.isFinite(hz) && hz > 0 ? bandOf(hz / 1000) : "?",
        mode: String(r.mode ?? "?"),
        snr: Number.isFinite(Number(r.sNR)) && r.sNR !== "" ? Number(r.sNR) : null,
        time: Number(r.flowStartSeconds) ? new Date(Number(r.flowStartSeconds) * 1000).toISOString() : "",
      };
    });

    const bands = new Map<string, PskBand>();
    for (const s of spots) {
      const b = bands.get(s.band) ?? { band: s.band, count: 0, maxKm: null };
      b.count++;
      if (s.distanceKm !== null && (b.maxKm === null || s.distanceKm > b.maxKm)) b.maxKm = s.distanceKm;
      bands.set(s.band, b);
    }

    // Farthest first, one row per receiver (its longest-distance report).
    const best = new Map<string, PskSpot>();
    for (const s of spots) {
      const cur = best.get(s.receiver);
      if (!cur || (s.distanceKm ?? -1) > (cur.distanceKm ?? -1)) best.set(s.receiver, s);
    }

    return {
      callsign: call,
      windowMinutes,
      count: spots.length,
      receivers: best.size,
      bands: [...bands.values()].sort((a, b) => b.count - a.count),
      farthest: [...best.values()].sort((a, b) => (b.distanceKm ?? -1) - (a.distanceKm ?? -1)).slice(0, MAX_FARTHEST),
    };
  });
}
