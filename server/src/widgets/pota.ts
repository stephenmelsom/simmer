import { cached, upstream, type Cached } from "../cache.js";

const POTA_URL = "https://api.pota.app/spot/activator";
const POTA_TTL = 60 * 1000; // spots churn fast; pota.app itself refreshes about every 30 s

/** Amateur HF/VHF bands by kHz range; a spot outside every range is reported as band "?". */
const BANDS: [string, number, number][] = [
  ["160m", 1800, 2000],
  ["80m", 3500, 4000],
  ["60m", 5330, 5410],
  ["40m", 7000, 7300],
  ["30m", 10100, 10150],
  ["20m", 14000, 14350],
  ["17m", 18068, 18168],
  ["15m", 21000, 21450],
  ["12m", 24890, 24990],
  ["10m", 28000, 29700],
  ["6m", 50000, 54000],
  ["2m", 144000, 148000],
  ["70cm", 420000, 450000],
];
export const POTA_BANDS = BANDS.map(([b]) => b);
export const POTA_MODES = ["CW", "SSB", "FT8", "FT4", "DATA", "AM", "FM", "RTTY"];
const DIGITAL = new Set(["FT8", "FT4", "RTTY", "PSK31", "JS8", "DATA", "OLIVIA", "MFSK"]);

export interface PotaSpot {
  id: number;
  time: string; // ISO, UTC
  activator: string;
  frequencyKhz: number | null;
  band: string;
  mode: string;
  park: string; // reference, e.g. "US-1993"
  parkName: string | null;
  location: string | null; // e.g. "US-NC"
  comment: string | null;
}

export function bandOf(khz: number | null): string {
  if (khz === null) return "?";
  return BANDS.find(([, lo, hi]) => khz >= lo && khz <= hi)?.[0] ?? "?";
}

function text(v: unknown): string | null {
  return typeof v === "string" && v.trim() ? v.trim() : null;
}

/** All current activator spots, newest first. One shared cache entry; filters apply per request. */
async function allSpots(): Promise<Cached<PotaSpot[]>> {
  return cached("pota:spots", POTA_TTL, async () => {
    const rows = await (await upstream(POTA_URL)).json();
    if (!Array.isArray(rows)) throw new Error("Unexpected POTA spot shape");
    return rows
      .filter((r: any) => r && !r.invalid && typeof r.activator === "string" && typeof r.reference === "string")
      .map((r: any): PotaSpot => {
        const khz = Number.isFinite(Number(r.frequency)) && r.frequency !== "" ? Number(r.frequency) : null;
        return {
          id: Number(r.spotId) || 0,
          time: typeof r.spotTime === "string" ? `${r.spotTime}Z` : "",
          activator: r.activator,
          frequencyKhz: khz,
          band: bandOf(khz),
          mode: (text(r.mode) ?? "?").toUpperCase(),
          park: r.reference,
          parkName: text(r.name) ?? text(r.parkName),
          location: text(r.locationDesc),
          comment: text(r.comments),
        };
      })
      .sort((a, b) => Date.parse(b.time) - Date.parse(a.time));
  });
}

/** Comma list → validated upper/lower-cased set; unknown values are an error so typos surface. */
export function parseFilter(raw: string | undefined, allowed: string[], label: string): Set<string> | null {
  if (!raw) return null;
  const want = raw.split(",").map((s) => s.trim()).filter(Boolean);
  const byLower = new Map(allowed.map((a) => [a.toLowerCase(), a]));
  const out = new Set<string>();
  for (const w of want) {
    const hit = byLower.get(w.toLowerCase());
    if (!hit) throw new Error(`Invalid ${label}: ${w} (allowed: ${allowed.join(", ")})`);
    out.add(hit);
  }
  return out.size ? out : null;
}

export async function getPotaSpots(
  bands: Set<string> | null,
  modes: Set<string> | null,
  max: number,
): Promise<Cached<PotaSpot[]>> {
  const all = await allSpots();
  const keep = (s: PotaSpot) => {
    if (bands && !bands.has(s.band)) return false;
    if (!modes) return true;
    // "DATA" matches any digital mode, so one filter covers FT8/FT4/RTTY/etc.
    return modes.has(s.mode) || (modes.has("DATA") && DIGITAL.has(s.mode));
  };
  return { ...all, data: all.data.filter(keep).slice(0, max) };
}
