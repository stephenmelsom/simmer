import { cached, upstream, type Cached } from "../cache.js";

const SWPC = "https://services.swpc.noaa.gov/products";
const SWPC_TTL = 15 * 60 * 1000; // scales/Kp forecast update every few hours; alerts as issued
const MAX_ALERTS = 5;
const ALERT_WINDOW_MS = 48 * 60 * 60 * 1000;

/** One NOAA scale reading: R (radio blackout), S (radiation storm), G (geomagnetic storm). */
export interface ScaleNow {
  r: number | null;
  s: number | null;
  g: number | null;
}

/** Forecast day: R minor/major and S probabilities (%) plus the predicted G level. */
export interface ScaleOutlook {
  date: string;
  rMinorProb: number | null;
  rMajorProb: number | null;
  sProb: number | null;
  g: number | null;
}

export interface KpPoint {
  time: string; // ISO, UTC, start of the 3-hour period
  kp: number;
  kind: "observed" | "estimated" | "predicted";
}

export interface SwpcAlert {
  id: string;
  issued: string; // ISO, UTC
  headline: string;
}

export interface SpaceWeather {
  now: ScaleNow;
  outlook: ScaleOutlook[];
  kp: KpPoint[];
  alerts: SwpcAlert[];
}

function int(v: unknown): number | null {
  if (v === null || v === undefined || v === "") return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

async function json(path: string): Promise<any> {
  return (await upstream(`${SWPC}/${path}`)).json();
}

/** noaa-scales.json is an object keyed "-1" (yesterday), "0" (now), "1".."3" (forecast days). */
function parseScales(doc: any): { now: ScaleNow; outlook: ScaleOutlook[] } {
  if (!doc || typeof doc !== "object" || !doc["0"]) throw new Error("Unexpected SWPC scales shape");
  const cur = doc["0"];
  const now = { r: int(cur.R?.Scale), s: int(cur.S?.Scale), g: int(cur.G?.Scale) };
  const outlook = ["1", "2", "3"]
    .map((k) => doc[k])
    .filter(Boolean)
    .map((d: any) => ({
      date: String(d.DateStamp ?? ""),
      rMinorProb: int(d.R?.MinorProb),
      rMajorProb: int(d.R?.MajorProb),
      sProb: int(d.S?.Prob),
      g: int(d.G?.Scale),
    }));
  return { now, outlook };
}

/** Planetary K forecast: 3-hourly points, observed history followed by the prediction. */
function parseKp(rows: any): KpPoint[] {
  if (!Array.isArray(rows)) throw new Error("Unexpected SWPC Kp shape");
  const pts: KpPoint[] = rows
    .filter((r) => r && typeof r.time_tag === "string" && Number.isFinite(Number(r.kp)))
    .map((r) => ({
      time: `${r.time_tag}Z`,
      kp: Number(r.kp),
      kind: r.observed === "observed" || r.observed === "estimated" ? r.observed : "predicted",
    }));
  // Keep the last 24 h of history plus the whole forecast.
  const cutoff = Date.now() - 24 * 60 * 60 * 1000;
  return pts.filter((p) => p.kind === "predicted" || Date.parse(p.time) >= cutoff);
}

/** alerts.json messages are teletype text; pull the ALERT/WARNING/WATCH/SUMMARY line as the headline. */
function parseAlerts(rows: any): SwpcAlert[] {
  if (!Array.isArray(rows)) throw new Error("Unexpected SWPC alerts shape");
  const cutoff = Date.now() - ALERT_WINDOW_MS;
  return rows
    .map((r): SwpcAlert | null => {
      const issued = typeof r?.issue_datetime === "string" ? `${r.issue_datetime.replace(" ", "T")}Z` : "";
      const msg = typeof r?.message === "string" ? r.message : "";
      const line = msg
        .split(/\r?\n/)
        .map((l: string) => l.trim())
        .find((l: string) => /^(ALERT|WARNING|WATCH|SUMMARY|EXTENDED WARNING|CANCEL WARNING|CONTINUED ALERT):/.test(l));
      if (!issued || !line || Number.isNaN(Date.parse(issued))) return null;
      return { id: String(r.product_id ?? ""), issued, headline: line };
    })
    .filter((a): a is SwpcAlert => a !== null && Date.parse(a.issued) >= cutoff)
    .sort((a, b) => Date.parse(b.issued) - Date.parse(a.issued))
    .slice(0, MAX_ALERTS);
}

export async function getSpaceWeather(): Promise<Cached<SpaceWeather>> {
  // One cache entry per product: once each has loaded, a single failing feed serves its own
  // stale copy instead of forcing all three to refetch.
  const [scales, kp, alerts] = await Promise.all([
    cached("swpc:scales", SWPC_TTL, async () => parseScales(await json("noaa-scales.json"))),
    cached("swpc:kp", SWPC_TTL, async () => parseKp(await json("noaa-planetary-k-index-forecast.json"))),
    cached("swpc:alerts", SWPC_TTL, async () => parseAlerts(await json("alerts.json"))),
  ]);
  return {
    data: { ...scales.data, kp: kp.data, alerts: alerts.data },
    stale: scales.stale || kp.stale || alerts.stale,
    fetchedAt: Math.min(scales.fetchedAt, kp.fetchedAt, alerts.fetchedAt),
  };
}
