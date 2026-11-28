export interface SessionInfo {
  name: string;
  email: string | null;
  groups: string[];
  admin: boolean;
}

export interface Placement {
  id: number;
  widget: "metar" | "solar" | "links" | "clock" | "hunting" | "gamelands" | "regs" | "maps" | "flightcats" | "windy" | "grayline" | "spaceweather" | "pota" | "repeaters" | "pskreporter" | "boardfeet" | "species" | "shopref";
  settings: Record<string, any>;
  grid_x: number;
  grid_y: number;
  w: number;
  h: number;
}

export interface Tab {
  id: string;
  title: string;
  widgets: Placement[];
}

export interface ResolvedDashboard {
  name: string;
  matchedGroup: string | null;
  skin: string;
  homeAirport: string;
  tabs: Tab[];
}

/** Server cache envelope: data + staleness flag. */
export interface Cached<T> {
  data: T;
  stale: boolean;
  fetchedAt: number;
}

export type FlightCategory = "VFR" | "MVFR" | "IFR" | "LIFR" | "UNKN";

export interface StationReport {
  icao: string;
  name: string | null;
  raw: string;
  observedAt: string | null;
  category: FlightCategory;
  wind: { direction: number | "VRB" | null; speedKt: number | null; gustKt: number | null };
  visibilitySm: number | null;
  ceilingFt: number | null;
  clouds: { cover: string; baseFt: number | null }[];
  tempC: number | null;
  dewpointC: number | null;
  altimeterInHg: number | null;
  taf: string | null;
}

export interface AreaStation {
  icao: string;
  name: string | null;
  category: FlightCategory;
  distanceNm: number;
  observedAt: string | null;
}

export interface FlightCatsReport {
  center: string;
  radiusNm: number;
  counts: Record<FlightCategory, number>;
  stations: AreaStation[];
}

export interface BandCondition {
  band: string;
  day: string;
  night: string;
}

export interface SolarReport {
  solarFlux: number | null;
  sunspots: number | null;
  aIndex: number | null;
  kIndex: number | null;
  xray: string | null;
  signalNoise: string | null;
  geomagField: string | null;
  updated: string | null;
  bands: BandCondition[];
  vhf: VhfCondition[];
  muf: number | null;
}

export interface VhfCondition {
  name: string;
  location: string;
  status: string;
}

export interface SpaceWeather {
  now: { r: number | null; s: number | null; g: number | null };
  outlook: { date: string; rMinorProb: number | null; rMajorProb: number | null; sProb: number | null; g: number | null }[];
  kp: { time: string; kp: number; kind: "observed" | "estimated" | "predicted" }[];
  alerts: { id: string; issued: string; headline: string }[];
}

export interface PotaSpot {
  id: number;
  time: string;
  activator: string;
  frequencyKhz: number | null;
  band: string;
  mode: string;
  park: string;
  parkName: string | null;
  location: string | null;
  comment: string | null;
}

export interface PskSpot {
  receiver: string;
  locator: string | null;
  where: string | null;
  distanceKm: number | null;
  band: string;
  mode: string;
  snr: number | null;
  time: string;
}

export interface PskReport {
  callsign: string;
  windowMinutes: number;
  count: number;
  receivers: number;
  bands: { band: string; count: number; maxKm: number | null }[];
  farthest: PskSpot[];
}

export interface CivilianWeather {
  tempC: number | null;
  feelsLikeC: number | null;
  humidityPct: number | null;
  windKmh: number | null;
  windDirection: number | null;
  condition: string;
  isDay: boolean;
  todayHighC: number | null;
  todayLowC: number | null;
}

export interface LinkHealth {
  url: string;
  up: boolean;
  status: number | null;
  ms: number | null;
}
