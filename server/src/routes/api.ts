import { Hono } from "hono";
import type { AuthEnv } from "../auth/middleware.js";
import { resolveDashboard, isAdmin } from "../dashboards.js";
import { exportYaml, importYaml, readConfigText, getAppConfig, ConfigError } from "../configYaml.js";
import { getMetars, validIcaos, getAreaCategories, clampRadius, ICAO_RE } from "../widgets/metar.js";
import { getSolar } from "../widgets/solar.js";
import { getOpenMeteo } from "../widgets/weather.js";
import { getLinkHealth } from "../widgets/links.js";
import { getMapPdf } from "../widgets/maps.js";
import { getSpaceWeather } from "../widgets/spaceweather.js";
import { getPotaSpots, parseFilter, POTA_BANDS, POTA_MODES } from "../widgets/pota.js";
import { getPskReports } from "../widgets/pskreporter.js";

export const apiRoutes = new Hono<AuthEnv>();

apiRoutes.get("/session", (c) => {
  const user = c.get("user");
  return c.json({
    name: user.name,
    email: user.email,
    groups: user.groups,
    admin: isAdmin(user.groups),
  });
});

apiRoutes.get("/dashboard", (c) => {
  const user = c.get("user");
  return c.json(resolveDashboard(user.groups));
});

// ---- Widget data (proxied + cached; the browser never talks upstream) ----

apiRoutes.get("/widgets/metar", async (c) => {
  const ids = c.req.query("ids") ?? getAppConfig().home_airport;
  const taf = c.req.query("taf") !== "0";
  try {
    const result = await getMetars(validIcaos(ids), taf);
    return c.json(result);
  } catch (err) {
    return c.json({ error: (err as Error).message }, upstreamStatus(err));
  }
});

apiRoutes.get("/widgets/flightcats", async (c) => {
  const center = (c.req.query("center") ?? getAppConfig().home_airport).toUpperCase();
  if (!ICAO_RE.test(center)) return c.json({ error: `Invalid ICAO code: ${center}` }, 400);
  try {
    return c.json(await getAreaCategories(center, clampRadius(c.req.query("radius"))));
  } catch (err) {
    return c.json({ error: (err as Error).message }, upstreamStatus(err));
  }
});

apiRoutes.get("/widgets/solar", async (c) => {
  try {
    return c.json(await getSolar());
  } catch (err) {
    return c.json({ error: (err as Error).message }, upstreamStatus(err));
  }
});

apiRoutes.get("/widgets/spaceweather", async (c) => {
  try {
    return c.json(await getSpaceWeather());
  } catch (err) {
    return c.json({ error: (err as Error).message }, upstreamStatus(err));
  }
});

apiRoutes.get("/widgets/pota", async (c) => {
  try {
    const bands = parseFilter(c.req.query("bands"), POTA_BANDS, "band");
    const modes = parseFilter(c.req.query("modes"), POTA_MODES, "mode");
    const max = Math.min(100, Math.max(1, Number(c.req.query("max")) || 25));
    return c.json(await getPotaSpots(bands, modes, max));
  } catch (err) {
    return c.json({ error: (err as Error).message }, upstreamStatus(err));
  }
});

apiRoutes.get("/widgets/pskreporter", async (c) => {
  const placement = Number(c.req.query("placement"));
  if (!Number.isInteger(placement)) return c.json({ error: "placement query param required" }, 400);
  try {
    return c.json(await getPskReports(placement));
  } catch (err) {
    const msg = (err as Error).message;
    const bad = msg.startsWith("Unknown") || msg.startsWith("Invalid") || msg.startsWith("No callsign");
    return c.json({ error: msg }, bad ? 400 : 502);
  }
});

apiRoutes.get("/widgets/weather", async (c) => {
  const lat = Number(c.req.query("lat"));
  const lon = Number(c.req.query("lon"));
  try {
    return c.json(await getOpenMeteo(lat, lon));
  } catch (err) {
    return c.json({ error: (err as Error).message }, upstreamStatus(err));
  }
});

apiRoutes.get("/widgets/links/health", async (c) => {
  const placement = Number(c.req.query("placement"));
  if (!Number.isInteger(placement)) return c.json({ error: "placement query param required" }, 400);
  try {
    return c.json(await getLinkHealth(placement));
  } catch (err) {
    return c.json({ error: (err as Error).message }, 400);
  }
});

apiRoutes.get("/widgets/maps/pdf", async (c) => {
  const placement = Number(c.req.query("placement"));
  const land = c.req.query("land") ?? "";
  if (!Number.isInteger(placement) || !land) return c.json({ error: "placement and land query params required" }, 400);
  try {
    const { data, stale } = await getMapPdf(placement, land);
    c.header("Content-Type", "application/pdf");
    c.header("Content-Disposition", `inline; filename="${land.replace(/[^a-z0-9-]/gi, "")}.pdf"`);
    c.header("Cache-Control", "private, max-age=3600");
    if (stale) c.header("X-Simmer-Stale", "1");
    return c.body(new Uint8Array(data));
  } catch (err) {
    const msg = (err as Error).message;
    return c.json({ error: msg }, msg.startsWith("Unknown") || msg.startsWith("Invalid") ? 400 : 502);
  }
});

// ---- YAML config round-trip ----

apiRoutes.get("/config/export", (c) => {
  if (!isAdmin(c.get("user").groups)) return c.json({ error: "admin group required" }, 403);
  c.header("Content-Type", "application/yaml; charset=utf-8");
  c.header("Content-Disposition", 'attachment; filename="simmer.yaml"');
  return c.body(exportYaml());
});

apiRoutes.post("/config/import", async (c) => {
  if (!isAdmin(c.get("user").groups)) return c.json({ error: "admin group required" }, 403);
  const text = await c.req.text();
  try {
    importYaml(text);
    return c.json({ ok: true });
  } catch (err) {
    return c.json({ error: (err as Error).message }, 400);
  }
});

// ---- In-app config editor (raw file text, so comments survive a round-trip) ----

apiRoutes.get("/config/raw", (c) => {
  if (!isAdmin(c.get("user").groups)) return c.json({ error: "admin group required" }, 403);
  return c.json({ yaml: readConfigText() });
});

apiRoutes.post("/config/save", async (c) => {
  const groups = c.get("user").groups;
  if (!isAdmin(groups)) return c.json({ error: "admin group required" }, 403);
  const text = await c.req.text();
  try {
    // Unlike /config/import, this keeps the author's formatting and guards
    // against an edit that would lock the author out of this very screen.
    importYaml(text, {
      preserveText: true,
      requireAdminGroups: groups,
      force: c.req.query("force") === "1",
      dryRun: c.req.query("dryRun") === "1",
    });
    return c.json({ ok: true });
  } catch (err) {
    // Only our own codes go out — YAMLParseError carries an unrelated `code`.
    const code = err instanceof ConfigError ? err.code : undefined;
    return c.json({ error: (err as Error).message, code }, 400);
  }
});

function upstreamStatus(err: unknown): 400 | 502 {
  const msg = (err as Error).message ?? "";
  return msg.startsWith("Invalid") || msg.startsWith("No airports") || msg.startsWith("Too many") ? 400 : 502;
}
