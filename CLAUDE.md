# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

Simmer is an aviation/radio homelab dashboard: a Hono/TypeScript backend + Svelte 5 SPA, shipped as one container, gated by Pocket ID (OIDC) group. Different household groups see different dashboards from a single deployment. The product spec is [`specs/prd.md`](specs/prd.md) and the README is the user-facing reference; this file covers what's non-obvious from reading a single file.

## Commands

Run from the repo root (npm workspaces: `server`, `web`).

```sh
npm install
AUTH_MODE=disabled npm run dev   # server :8686 + Vite :5173 (proxies /api,/auth,/health → :8686)
npm run check                    # tsc --noEmit on server + svelte-check on web — run before committing
npm run build                    # web → web/dist, server → server/dist
```

- Develop against **http://localhost:5173** (Vite), not :8686 — the SPA is served by Vite in dev and proxies API/auth calls to the backend.
- `AUTH_MODE=disabled` fakes a session so you don't need Pocket ID. Vary the fake identity with `DEV_USER` and `DEV_GROUPS` (comma-separated) to test group-gated dashboard resolution and admin gating.
- There is **no test suite and no linter** — `npm run check` (typecheck) is the only automated gate.
- To run a single workspace's script: `npm run <script> --workspace=server` (or `web`).

## Architecture

One container, two parts. The backend owns all upstream network access; the browser only ever talks to our own `/api`.

- **`server/`** — Hono (Node/ESM). Note ESM import paths use `.js` extensions even for `.ts` source files (TypeScript `NodeNext`). Entry `index.ts` calls `loadConfigAtBoot()` then `buildApp()`.
- **`web/`** — Svelte 5 SPA (uses runes: `$state`, etc.). `App.svelte` fetches `/api/session` + `/api/dashboard`, then renders widget placements onto a 12-column CSS grid (`--gx/--gy/--gw/--gh`, 88px rows).

### Request pipeline (`server/src/app.ts`)
`/health` (open) → `/auth/*` (open) → `requireAuth` middleware gates **everything else** → `/api/*` routes → static file serving + SPA fallback (`serveStatic` + index.html for any non-file path). Order matters: auth is applied with `app.use("*", requireAuth)` before the API and static routes, so both are session-gated.

### Auth & sessions
- **Two auth modes** selected by `AUTH_MODE` (`env.ts`): `oidc` (default, requires `SESSION_SECRET` + `OIDC_*` or the process throws at boot) and `disabled` (dev, injects a fake `DEV_SESSION`).
- OIDC flow (`auth/oidc.ts` + `routes/auth.ts`): authorization-code + PKCE against Pocket ID via `openid-client`. Groups come from the ID token `groups` claim, falling back to the userinfo endpoint (Pocket ID only exposes groups there when the scope is enabled) — **group routing depends on the groups claim being present**.
- Sessions live in SQLite (`sessions` table), keyed by a random id carried in an HMAC-**signed** httpOnly cookie (`auth/session.ts`). `sign`/`unsign` use `SESSION_SECRET`; `unsign` is timing-safe.
- Gotcha worth preserving: the short-lived OIDC transaction cookie and callback URL. The txn payload (PKCE verifier + state) is **base64url-encoded** before signing because raw JSON quotes/commas make browsers silently drop the cookie. And the callback URL is rebuilt on `env.baseUrl` (`routes/auth.ts`) because behind Caddy the request arrives over plain HTTP but the registered redirect URI is the public HTTPS one.

### Config: SQLite is source of truth, YAML is the portable snapshot (`configYaml.ts`)
- App-level settings (`skin`, `home_airport`, `group_dashboards`, `default_dashboard`) live **only in YAML** and load into an in-memory `appConfig` at boot. Dashboards + widget placements **round-trip** between YAML and the `dashboards`/`widget_placements` SQLite tables.
- Boot: if no config file exists, write the `DEFAULT_CONFIG` template; always read app config from it; seed SQLite from its dashboards **only when the DB is empty**. After seeding, SQLite is authoritative for dashboards.
- Import (`POST /api/config/import`) replaces all dashboards atomically (`replaceAllDashboards`, a single transaction) and rewrites the YAML file from the DB. It validates that every dashboard referenced by `group_dashboards`/`default_dashboard` is actually defined.
- Changing dashboards means editing `data/simmer.yaml` + restart, POSTing to the import endpoint, **or** the in-app CONFIG editor (admins only — see below).

### In-app config editor (`web/src/components/ConfigEditor.svelte`)
Admins get a `CONFIG` button in the status strip that opens a full-screen YAML textarea; saving applies immediately, no restart. Two endpoints back it, deliberately kept separate from `/config/import` so the scripted path's semantics stay frozen:
- `GET /api/config/raw` → `{ yaml }`, the **file bytes** (`readConfigText()`), not `exportYaml()`. `exportYaml` is a DB projection and drops every comment — and the comments in `DEFAULT_CONFIG` are the only documentation of the per-widget settings keys.
- `POST /api/config/save` → `importYaml(text, { preserveText: true, requireAdminGroups })`, plus `?dryRun=1` (validate only) and `?force=1` (past the admin guard). `preserveText` writes the **submitted text verbatim** (after a `.bak` copy) instead of a normalized re-serialization. This is lossless: `loadConfigAtBoot` re-parses through the same `applyAppConfig`/`dashboardsFromYaml` normalizers, so raw text round-trips to identical state.
- **Admin guard** (`assertKeepsAdmin`): refuses a config whose first `group_dashboards` entry names a group the submitter isn't in, and refuses an empty mapping (which would make everyone an admin — a self-escalating path, since importing config is what rewrites the mapping). It runs *after* validation but *before* any mutation, so a refusal leaves the running config untouched. Throws `ConfigError` with `code: "admin_lockout"`, which the UI turns into an "APPLY ANYWAY" button. If someone does force a lockout, recovery is editing `data/simmer.yaml` on disk + restart — `appConfig` always reloads from the file at boot.
- `onSaved={load}` in `App.svelte` re-fetches session + dashboard and re-applies the skin attribute, so changes land live. Note every save reassigns placement ids (`replaceAllDashboards` wipes and reinserts), so widgets remount and the `links:<placementId>` health cache re-warms — accepted, not a bug.

### Tabs (`dashboard_tabs`, `TabBar.svelte`, `TabGrid.svelte`)
A dashboard has ordered tabs, each with its own 12-col grid (y restarts at 0). In YAML a dashboard uses `tabs: [{id, title, widgets}]` **or** a flat `widgets:` list (= one implicit tab, slug `main`) — never both (`tabsFromYaml` rejects it). Tabs sit *inside* the resolved dashboard: group resolution and `isAdmin` are unaffected, and there is no per-tab group filter. `exportYaml` re-emits the flat form for single-`main` dashboards so old configs round-trip unchanged. `db.ts` migrates pre-tab databases at open (adds `widget_placements.tab_id`, creates a `main` tab per dashboard).
- `/api/dashboard` returns `tabs: [{id, title, widgets}]` (always ≥1), not `widgets`.
- Frontend: active tab = `location.hash`; unknown/missing hash → first tab (so a save that removes the current tab falls back cleanly). Tabs lazy-mount on first visit, then stay mounted (`hidden`) so switching back doesn't refetch — consequently hidden tabs keep their widget polling timers running. TabBar is hidden when there's only one tab.

### Dashboard resolution & admin (`dashboards.ts`)
- `resolveDashboard`: walk `group_dashboards` top-to-bottom, first group the user is in wins; else `default_dashboard`.
- `isAdmin`: the **first-listed** group in `group_dashboards` is the admin group (config export/import/edit is restricted to it). Edge case: an empty mapping means there's no admin concept yet, so any authenticated user may manage config. That `true` fallback is deliberate — flipping it to `false` would make a hand-written config with no mapping unrecoverable. The input is guarded instead, at save time (`assertKeepsAdmin`).

### Widgets (`server/src/widgets/`, `web/src/widgets/`)
Widgets are first-party — no plugin framework. Each server widget is a fetcher wrapped in `cached()` (`cache.ts`): a TTL cache with **stale-on-error** (serves the last good value flagged `stale: true` when the upstream refresh fails) and in-flight de-duplication (concurrent requests for a key share one fetch). All upstream calls go through `upstream()`, which sets the Simmer `User-Agent` and a hard timeout. Widget responses are wrapped `{ data, stale, fetchedAt }`.

Eighteen widget types (the `WidgetType` union in `db.ts` and `web/src/lib/types.ts`, and `WIDGET_TYPES` in `configYaml.ts` must stay in sync): `metar`, `solar` (HamQSL HF propagation), `links` (bookmarks + optional server-side health-ping), `clock` (Open-Meteo *or* home-airport METAR — never both), `hunting`, `gamelands`, `regs`, `maps`, `flightcats`, `windy`, the Radio tab's `grayline`, `spaceweather`, `pota`, `repeaters`, `pskreporter`, and the Woodworking tab's `boardfeet`, `species`, `shopref`. Adding a widget type touches: both unions, `WIDGET_TYPES`, a fetcher + API route, and the `{#if}` dispatch in `TabGrid.svelte`.

The `hunting` widget is config-only (no server fetcher): seasons live in the placement's `settings`. Optional `zones: [{id,label}]` + `default_zone` render a picker (choice kept in browser `localStorage`, key `simmer:hunting:zone`), and each season can carry `zones: {<id>: {start,end,note}}` overrides; without `zones` it behaves as a flat list. Both `hunting` and `gamelands` take `valid_through: "YYYY-MM-DD"` and show a red EXPIRED badge (list dimmed) once it passes; `hunting` also flags itself when every season has closed, even without it.

The `gamelands` widget (which replaced `hunting` in the default config; the `hunting` type is still supported) is likewise config-only: `settings.lands` is a hand-curated list (`id`, `name`, `zone`, `days`, `sunday`, `permit`, `rules[]`, `seasons[]` = that land's deer/bear dates, `url`, `updated`) shown through a picker (`localStorage` key `simmer:gamelands:selected`). A land spanning several deer/bear zones gets one entry per county group because dates differ by zone. `settings.seasons` holds statewide seasons for the Statewide section; a season may carry `caveat` (+ optional `caveat_from`) to render amber with a (!) toggle (shown under the land's own Seasons, above Notes). The source of truth for rules is the per-land rule in NC Admin Code 15A NCAC 10D .02xx (fetchable from reports.oah.state.nc.us); no NCWRC API carries rules.

The `regs` widget is a config-only quick reference: `settings.species[]` (`id`, `name`, `icon`, `facts[]` as label/value rows, `notes[]`, `url`, `updated`) behind a picker (`localStorage` key `simmer:regs:selected`), plus `valid_through` for the EXPIRED badge. Sources: 15A NCAC 10B (deer/bear/turkey/small game), G.S. 103-2 and 113-291.1 (Sunday, hours, methods), and the annual NCWRC migratory game bird proclamation (dove, woodcock, ducks, geese); season dates are deliberately not duplicated here. A season in the gamelands widget may list split segments in `windows` so gaps read closed.

The `flightcats` widget tallies VFR/MVFR/IFR/LIFR across *every* METAR station within `radius_nm` (clamped 10–150) of `center` (default `home_airport`; the center itself is excluded). `metar.ts:getAreaCategories` looks up the center's coordinates (AWC `stationinfo`, cached 24h — an unknown id comes back as an *empty body*, not `[]`), asks AWC for a `bbox` of METARs, trims the box corners by great-circle distance, and buckets each ob through the same `toReport()`/`flightCategory` as the cards (AWC's own `fltCat` is ignored so the two never disagree).

The `windy` widget is client-only and the one deliberate exception to "the browser only talks to `/api`": it iframes `embed.windy.com/embed.html` directly (an interactive tiled map can't be proxied; no key needed for the embed). `settings.layers` are Windy overlay ids rendered as buttons; switching rebuilds the iframe `src`. Choice kept in `localStorage` (`simmer:windy:overlay`). Verified overlay ids: radar, satellite, clouds, cbase, visibility, wind, gust, rain, temp, pressure, cape, thunder. Adding a CSP later would need `frame-src https://embed.windy.com`.

Radio tab widgets:
- `grayline` is client-only: sun position (low-precision NOAA formulas), the night/twilight shading and sunrise/sunset are computed in `GrayLine.svelte` and drawn on a canvas. The land outline is `web/src/lib/worldLand.ts`, an SVG path **generated** from Natural Earth 110m (world-atlas `land-110m.json`, equirectangular 360×180). Rings that cross the antimeridian are unwrapped and drawn twice (shifted 360°), because otherwise the stitched Chukotka/Fiji rings draw lines across the whole map.
- `spaceweather` (`widgets/spaceweather.ts`) merges three NOAA SWPC JSON products (`noaa-scales.json` keyed `"-1"`/`"0"`…`"3"`, the Kp forecast, `alerts.json`). Each product has its own 15-min cache key. The VHF/aurora/E-skip + MUF lines come from `getSolar()` (HamQSL `calculatedvhfconditions`), and the widget calls `/api/widgets/solar` too, so there's no extra upstream call.
- `pota` (`widgets/pota.ts`): one shared 60 s cache of `api.pota.app/spot/activator`. The band/mode filters are applied per request, and unknown values are a 400 so config typos show up. Frequencies come in as kHz strings. `bandOf()` (kHz → band) is shared with pskreporter.
- `pskreporter` (`widgets/pskreporter.ts`): the callsign is read from the **placement's stored settings** (same pattern as `maps`/`links`), never from the request. TTL is 5 min because PSK Reporter asks clients not to poll more often than that. The XML needs `htmlEntities: true` (region names carry `&#351;`-style entities). Distance uses the reported sender locator, falling back to settings `lat/lon`.
- `repeaters` is config-only. The default config ships an empty list, so it needs real local data entered by hand.

Woodworking tab widgets (all browser-only / config-only, no server fetcher):
- `boardfeet`: cut-list calculator. Thickness in quarters (4/4 = 1"), BF = qty × T × W × L(in) / 144. Rows and the IN/FT toggle are per browser (`simmer:boardfeet:rows`, `simmer:boardfeet:unit`, both JSON). Switching units converts the entered lengths. Settings: `waste_percent`, `price_per_bf`, `prices: [{name, price}]`. Cost is hidden unless every row has a price.
- `species`: picker (`simmer:species:selected`) plus a movement calculator, ΔW = W × C × ΔMC (flatsawn → `ct`, quartersawn → `cr`; valid 6–14% MC). Seed values come from the USDA Wood Handbook FPL-GTR-190: Table 5-3b 12% rows (`janka`, `sg`) and Table 13-5 (`cr`/`ct`). Weight is derived as sg × 62.4 × 1.12.
- `shopref`: generic `sections: [{id, title, columns[], rows[[]], notes[], url, updated}]` tables behind a picker (`simmer:shopref:selected`), plus an always-on fraction/decimal/mm converter. Parsing and fraction formatting live in `web/src/lib/inches.ts`. The shared `.field`/`.btn` input styles are in `app.css`.

Aviation numbers stay aviation (knots, SM, inHg) regardless of the `units` setting; `units` (imperial default / metric) only affects displayed temp/wind, and the raw METAR string is always the unmodified °C teletype. METAR parsing uses `metar-taf-parser` (don't hand-roll); flight category is derived from ceiling + visibility in `metar.ts:flightCategory`.

The `maps` widget shows each gameland's official NCWRC PDF map. `settings.maps[]` is `{id, name, url}` keyed by the same ids as the gamelands `lands`; it has no picker and follows the Gamelands selection (`simmer:gamelands:selected`; `Gamelands.svelte` dispatches a `simmer:gamelands:select` window event because `storage` events don't fire in the same tab). The browser requests `/api/widgets/maps/pdf?placement=&land=`; the server looks the URL up from the placement's stored settings (never from the request), requires https on an ncwildlife host, checks the `%PDF` magic, and caches the bytes 24h (`widgets/maps.ts`). PDFs are indexed on the NCWRC game-lands-maps pages (piedmont/mountain/coastal).

## Deployment notes

Single container (`Dockerfile`, `docker-compose.yml`), runs as uid `node`, serves the built SPA from `STATIC_DIR=/app/web`, data in the `/data` volume (`simmer.db` + `simmer.yaml`). **Create `./data` yourself before first `docker compose up`** — a Docker-auto-created bind mount is root-owned and the non-root container can't open SQLite (`SQLITE_CANTOPEN`). Fronted by Caddy on the LAN/Tailscale (not public). See the README for the Pocket ID client registration steps (callback `https://themelsoms.com/auth/callback`, PKCE + groups scope) and the `SQLITE_CANTOPEN` fix.
