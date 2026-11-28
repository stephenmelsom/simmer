import fs from "node:fs";
import path from "node:path";
import YAML from "yaml";
import { env } from "./env.js";
import {
  DEFAULT_TAB_SLUG,
  dashboardCount,
  listDashboards,
  listTabPlacements,
  listTabs,
  replaceAllDashboards,
  type TabInput,
  type WidgetType,
} from "./db.js";

/**
 * The YAML file is the portable snapshot: group→dashboard mapping + app
 * settings live here (config, not tables), while dashboards/widgets round-trip
 * between here and SQLite. SQLite is the source of truth once seeded.
 */

export interface GroupMapping {
  group: string;
  dashboard: string;
}

export interface AppConfig {
  skin: string;
  home_airport: string;
  group_dashboards: GroupMapping[];
  default_dashboard: string;
}

interface YamlWidget {
  widget: WidgetType;
  x?: number;
  y?: number;
  w?: number;
  h?: number;
  settings?: Record<string, unknown>;
}

interface YamlTab {
  id: string;
  title?: string;
  widgets?: YamlWidget[];
}

/** A dashboard is either a flat `widgets:` list (one implicit tab) or an ordered `tabs:` list. */
interface YamlDashboard {
  widgets?: YamlWidget[];
  tabs?: YamlTab[];
}

interface YamlShape extends Partial<AppConfig> {
  dashboards?: Record<string, YamlDashboard>;
}

const TAB_SLUG = /^[a-z0-9][a-z0-9-]*$/;

const WIDGET_TYPES: WidgetType[] = ["metar", "solar", "links", "clock", "hunting", "gamelands", "regs", "maps", "flightcats", "windy", "grayline", "spaceweather", "pota", "repeaters", "pskreporter", "boardfeet", "species", "shopref"];

let appConfig: AppConfig = {
  skin: "aviation",
  home_airport: "KBOI",
  group_dashboards: [],
  default_dashboard: "default",
};

export function getAppConfig(): AppConfig {
  return appConfig;
}

function parseYamlFile(file: string): YamlShape {
  const doc = YAML.parse(fs.readFileSync(file, "utf8"));
  if (!doc || typeof doc !== "object") throw new Error(`${file} is not a YAML mapping`);
  return doc as YamlShape;
}

function applyAppConfig(doc: YamlShape): void {
  appConfig = {
    skin: typeof doc.skin === "string" ? doc.skin : "aviation",
    home_airport: typeof doc.home_airport === "string" ? doc.home_airport.toUpperCase() : "KBOI",
    group_dashboards: Array.isArray(doc.group_dashboards)
      ? doc.group_dashboards
          .filter((m): m is GroupMapping => !!m && typeof m.group === "string" && typeof m.dashboard === "string")
      : [],
    default_dashboard: typeof doc.default_dashboard === "string" ? doc.default_dashboard : "default",
  };
}

function widgetsFromYaml(list: YamlWidget[] | undefined, where: string): TabInput["widgets"] {
  return (list ?? []).map((wgt) => {
    if (!WIDGET_TYPES.includes(wgt.widget)) throw new Error(`Unknown widget type "${wgt.widget}" in ${where}`);
    return {
      widget: wgt.widget,
      settings: wgt.settings ?? {},
      grid_x: wgt.x ?? 0,
      grid_y: wgt.y ?? 0,
      w: wgt.w ?? 4,
      h: wgt.h ?? 2,
    };
  });
}

function tabsFromYaml(name: string, d: YamlDashboard | null | undefined): TabInput[] {
  if (d?.tabs === undefined) {
    return [{ slug: DEFAULT_TAB_SLUG, title: "Main", widgets: widgetsFromYaml(d?.widgets, `dashboard "${name}"`) }];
  }
  if (d.widgets !== undefined) {
    throw new Error(`Dashboard "${name}" defines both widgets: and tabs: — use one or the other`);
  }
  if (!Array.isArray(d.tabs) || d.tabs.length === 0) {
    throw new Error(`Dashboard "${name}" has an empty tabs: list`);
  }
  const seen = new Set<string>();
  return d.tabs.map((t, i) => {
    const slug = t?.id;
    if (typeof slug !== "string" || !TAB_SLUG.test(slug)) {
      throw new Error(`Tab ${i + 1} of dashboard "${name}" needs an id of lowercase letters, digits and dashes`);
    }
    if (seen.has(slug)) throw new Error(`Dashboard "${name}" has two tabs with id "${slug}"`);
    seen.add(slug);
    return {
      slug,
      title: typeof t.title === "string" && t.title.trim() ? t.title.trim() : slug,
      widgets: widgetsFromYaml(t.widgets, `tab "${slug}" of dashboard "${name}"`),
    };
  });
}

function dashboardsFromYaml(doc: YamlShape) {
  return Object.entries(doc.dashboards ?? {}).map(([name, d]) => ({ name, tabs: tabsFromYaml(name, d) }));
}

/** Serialize app config + all dashboards from SQLite into YAML. */
export function exportYaml(): string {
  const dashboards: Record<string, YamlDashboard> = {};
  for (const d of listDashboards()) {
    const tabs = listTabs(d.id).map((t) => ({
      id: t.slug,
      title: t.title,
      widgets: listTabPlacements(t.id).map((p) => ({
        widget: p.widget,
        x: p.grid_x,
        y: p.grid_y,
        w: p.w,
        h: p.h,
        settings: p.settings,
      })),
    }));
    // Stay on the flat form for implicit-tab dashboards so old configs round-trip unchanged.
    dashboards[d.name] =
      tabs.length === 1 && tabs[0].id === DEFAULT_TAB_SLUG ? { widgets: tabs[0].widgets } : { tabs };
  }
  const doc: YamlShape = {
    skin: appConfig.skin,
    home_airport: appConfig.home_airport,
    group_dashboards: appConfig.group_dashboards,
    default_dashboard: appConfig.default_dashboard,
    dashboards,
  };
  return YAML.stringify(doc, { lineWidth: 120 });
}

/** The config file exactly as it sits on disk — comments and formatting intact. */
export function readConfigText(): string {
  try {
    return fs.readFileSync(env.configFile, "utf8");
  } catch {
    // Shouldn't happen (loadConfigAtBoot writes the template), but a regenerated
    // snapshot beats an error page.
    return exportYaml();
  }
}

/** Thrown for config problems; `code` lets the UI offer a targeted recovery. */
export class ConfigError extends Error {
  constructor(message: string, readonly code?: string) {
    super(message);
    this.name = "ConfigError";
  }
}

export interface ImportOptions {
  /**
   * Persist the submitted text verbatim instead of a normalized re-serialization,
   * and keep a .bak of the previous file. The in-app editor round-trips this file,
   * and YAML.stringify drops every comment — which is where the settings are
   * documented. Round-tripping raw text is lossless: loadConfigAtBoot re-parses it
   * through the same normalizers, so the resulting state is identical either way.
   */
  preserveText?: boolean;
  /**
   * Groups of the user making the change; refuses configs that would strip their
   * own admin access. See isAdmin() — admin is the first group_dashboards entry,
   * so a stray edit here is self-locking (or self-escalating, when emptied).
   */
  requireAdminGroups?: string[];
  /** Apply anyway, past the admin guard. */
  force?: boolean;
  /** Validate only — never touches SQLite or the file. */
  dryRun?: boolean;
}

/** Refuse a config that would cost the author the admin rights they're using. */
function assertKeepsAdmin(doc: YamlShape, actorGroups: string[]): void {
  const nextAdmin = Array.isArray(doc.group_dashboards) ? doc.group_dashboards[0]?.group : undefined;
  if (typeof nextAdmin !== "string" || !nextAdmin) {
    throw new ConfigError(
      "group_dashboards is empty, which would make every signed-in user an admin. Add an admin group as the first entry.",
      "admin_lockout",
    );
  }
  if (!actorGroups.includes(nextAdmin)) {
    throw new ConfigError(
      `This config makes "${nextAdmin}" the admin group and you're not in it — saving would lock you out of this editor.`,
      "admin_lockout",
    );
  }
}

/** Import a YAML snapshot: replaces dashboards in SQLite and rewrites the config file. */
export function importYaml(text: string, opts: ImportOptions = {}): void {
  const doc = YAML.parse(text) as YamlShape;
  if (!doc || typeof doc !== "object") throw new Error("Import is not a YAML mapping");
  const dashboards = dashboardsFromYaml(doc);
  const names = new Set(dashboards.map((d) => d.name));
  const referenced = [
    ...(Array.isArray(doc.group_dashboards) ? doc.group_dashboards.map((m) => m?.dashboard) : []),
    doc.default_dashboard,
  ].filter((n): n is string => typeof n === "string");
  for (const n of referenced) {
    if (!names.has(n)) throw new Error(`Config references dashboard "${n}" that is not defined under dashboards:`);
  }
  // Runs before any mutation, so a refusal leaves the running config untouched.
  if (opts.requireAdminGroups && !opts.force) assertKeepsAdmin(doc, opts.requireAdminGroups);
  if (opts.dryRun) return;

  applyAppConfig(doc);
  replaceAllDashboards(dashboards);
  fs.mkdirSync(path.dirname(env.configFile), { recursive: true });
  if (opts.preserveText) {
    // The editor has no undo of its own; keep one step back on disk.
    if (fs.existsSync(env.configFile)) fs.copyFileSync(env.configFile, `${env.configFile}.bak`);
    fs.writeFileSync(env.configFile, text.endsWith("\n") ? text : `${text}\n`, "utf8");
  } else {
    fs.writeFileSync(env.configFile, exportYaml(), "utf8");
  }
}

const DEFAULT_CONFIG = `# Simmer configuration — https://simmer.themelsoms.com
# Edit this file (or use /api/config/import) and restart to apply.
skin: aviation            # aviation | workshop | field | crt
home_airport: KHRJ        # drives the status-strip flight-category chip

# Checked top to bottom; the first group the user is in wins.
group_dashboards:
  - group: admins
    dashboard: admin
  - group: adults
    dashboard: home
  - group: kids
    dashboard: kids
  - group: guests
    dashboard: guest
default_dashboard: guest  # anyone in no listed group

dashboards:
  admin:
    tabs:
      - id: overview
        title: Overview
        widgets:
          - widget: clock
            x: 0
            y: 0
            w: 4
            h: 2
            settings:
              weather_source: open-meteo   # open-meteo | metar — never both
              latitude: 35.3794
              longitude: -78.7356
              place: Erwin
              units: imperial              # imperial (°F) | metric (°C)
          - widget: metar
            x: 4
            y: 0
            w: 5
            h: 3
            settings:
              airports: [KHRJ]
              show_taf: true
              refresh_seconds: 300
              units: imperial              # pulled-out T/DP; the raw METAR stays °C
          # Tally of VFR/MVFR/IFR/LIFR across every METAR station within radius_nm
          # of center (center itself excluded), found by area — no airport list to keep.
          - widget: flightcats
            x: 9
            y: 0
            w: 3
            h: 3
            settings:
              center: KHRJ                 # defaults to home_airport
              radius_nm: 60                # clamped to 10–150
              refresh_seconds: 300
          - widget: solar
            x: 0
            y: 2
            w: 4
            h: 4
            settings: {}
          - widget: links
            x: 4
            y: 3
            w: 8
            h: 3
            settings:
              groups:
                - name: Infra
                  items:
                    - name: Outline Wiki
                      url: https://outline.themelsoms.com
                      icon: "📖"
                      healthcheck: true    # health dot: server-side HEAD ping
                    - name: Pocket ID
                      url: https://id.themelsoms.com
                      icon: "🔑"
                      healthcheck: true
                - name: Flying
                  items:
                    - name: SkyVector
                      url: https://skyvector.com
                      icon: "🗺️"
                    - name: 1800wxbrief
                      url: https://www.1800wxbrief.com
                      icon: "🌤️"
                    - name: FlightAware
                      url: https://flightaware.com
                      icon: "✈️"
                - name: Radio
                  items:
                    - name: QRZ
                      url: https://www.qrz.com
                      icon: "📻"
                    - name: PSK Reporter
                      url: https://pskreporter.info/pskmap.html
                      icon: "📡"
                    - name: POTA
                      url: https://pota.app
                      icon: "🏞️"
      - id: aviation
        title: Aviation
        widgets:
          # Interactive Windy map (loads embed.windy.com in the browser, not proxied).
          # layers: overlay ids shown as buttons, in order — bare ids get a built-in
          # label, or use {id, label}. The picked layer is remembered per browser.
          - widget: windy
            x: 0
            y: 0
            w: 8
            h: 8
            settings:
              lat: 35.3794
              lon: -78.7356
              zoom: 8                      # 3–12
              product: ecmwf               # forecast model for non-radar layers
              default_layer: radar
              layers: [radar, satellite, clouds, cbase, visibility, wind, gust, rain, temp, pressure, cape, thunder]
              units: imperial              # °F / in; wind is always kt
          - widget: metar
            x: 8
            y: 0
            w: 4
            h: 8
            settings:
              airports: [KHRJ, KRDU, KFAY, KTTA, KJNX, KPOB, KSOP, KRWI]
              show_taf: true
              refresh_seconds: 300
              units: imperial
      - id: radio
        title: Radio
        widgets:
          # Day/night map with the gray line (sun +1° to −6°), UTC clock, local
          # sunrise/sunset and Maidenhead grid. Computed in the browser — no upstream.
          - widget: grayline
            x: 0
            y: 0
            w: 8
            h: 4
            settings:
              lat: 35.3794
              lon: -78.7356
              place: Erwin
          # NOAA SWPC R/S/G scales, Kp (last 24 h + forecast), 3-day outlook and
          # 48 h of alerts, plus VHF aurora/E-skip + MUF from the HamQSL feed.
          # vhf_locations: HamQSL locations to show (northern_hemi, north_america,
          # europe, europe_6m, europe_4m); default northern_hemi + north_america.
          - widget: spaceweather
            x: 8
            y: 0
            w: 4
            h: 6
            settings:
              refresh_seconds: 900
          # Live POTA activator spots. bands (160m … 70cm) and modes (CW, SSB, FT8,
          # FT4, DATA = any digital, AM, FM, RTTY) filter; omit either for all.
          - widget: pota
            x: 0
            y: 4
            w: 5
            h: 5
            settings:
              bands: [40m, 20m, 17m, 15m, 10m]
              modes: []
              max: 30
          # Who's hearing you, from PSK Reporter (polled at most every 5 min).
          # window_minutes: 15–1440. lat/lon: fallback for distances when your
          # reports carry no locator.
          - widget: pskreporter
            x: 5
            y: 4
            w: 3
            h: 5
            settings:
              callsign: ""                 # your call, e.g. N0CALL
              window_minutes: 60
              lat: 35.3794
              lon: -78.7356
          # Hand-kept repeater list. Each entry: freq (required), offset, tone,
          # mode, name, location, notes, url. Bump updated when you re-check.
          - widget: repeaters
            x: 8
            y: 6
            w: 4
            h: 3
            settings:
              updated: ""
              repeaters: []
              # - { freq: "146.940", offset: "-0.6", tone: "100.0", mode: FM, name: Example, location: Somewhere }
      - id: woodworking
        title: Woodworking
        widgets:
          # Board-feet cut list, computed in the browser; rows are kept per browser
          # (localStorage). BF = qty × (quarters/4) × width" × length" / 144.
          # waste_percent: added on top of the total (default 15).
          # price_per_bf: optional default $/BF. prices: optional [{name, price}] —
          # adds a species column, and a row with a species uses that price.
          - widget: boardfeet
            x: 0
            y: 0
            w: 7
            h: 5
            settings:
              waste_percent: 15
              prices: []
              # - { name: Red oak, price: 6.50 }
          # Species reference + wood movement calculator. Each species: id, name,
          # janka (side hardness, lbf @12% MC), sg (specific gravity @12% MC),
          # cr / ct (radial / tangential dimensional-change coefficient per 1% MC,
          # valid 6–14% MC), notes[], cautions[], url. Movement = width × C × ΔMC;
          # flatsawn uses ct, quartersawn uses cr. mc_from / mc_to: calculator
          # defaults. Values from the USDA FPL Wood Handbook (FPL-GTR-190, 2010):
          # Table 5-3b (12% MC rows) and Table 13-5. Hickory = shagbark (cr/ct are
          # the handbook's "true hickory" group); SYP = loblolly.
          - widget: species
            x: 7
            y: 0
            w: 5
            h: 5
            settings:
              source: https://www.fpl.fs.usda.gov/documnts/fplgtr/fplgtr190/fplgtr190.pdf
              default: red-oak
              mc_from: 6
              mc_to: 12
              species:
                - { id: red-oak, name: Red oak (northern), janka: 1290, sg: 0.63, cr: 0.00158, ct: 0.00369, notes: ["Open pores; not rot-resistant — keep it indoors", "Quartersawn shows ray fleck"] }
                - { id: white-oak, name: White oak, janka: 1360, sg: 0.68, cr: 0.00180, ct: 0.00365, notes: ["Tyloses plug the pores — the outdoor / watertight oak", "Quartersawn: strong ray fleck, the classic Arts & Crafts look"], cautions: ["High tannin: steel fasteners and steel wool stain it black"] }
                - { id: hard-maple, name: Hard maple (sugar), janka: 1450, sg: 0.63, cr: 0.00165, ct: 0.00353, notes: ["Burns easily with dull bits or slow feed", "Blotches under pigment stain — use a dye or conditioner"] }
                - { id: soft-maple, name: Soft maple (red), janka: 950, sg: 0.54, cr: 0.00137, ct: 0.00289, notes: ["Easier to work than hard maple; good paint grade", "Blotches under stain"] }
                - { id: cherry, name: Black cherry, janka: 950, sg: 0.50, cr: 0.00126, ct: 0.00248, notes: ["Darkens noticeably with light over months", "Blotch-prone under stain; burns with router bits"] }
                - { id: walnut, name: Black walnut, janka: 1010, sg: 0.55, cr: 0.00190, ct: 0.00274, notes: ["Sapwood is pale; steaming or selection evens it out"], cautions: ["Dust is a known skin and respiratory sensitizer"] }
                - { id: white-ash, name: White ash, janka: 1320, sg: 0.60, cr: 0.00169, ct: 0.00274, notes: ["Tough and shock-resistant: tool handles, bats", "Bends well when steamed"] }
                - { id: poplar, name: Yellow-poplar, janka: 540, sg: 0.42, cr: 0.00158, ct: 0.00289, notes: ["Heartwood runs green to purple; paint-grade and secondary wood", "Machines cleanly, fuzzes when sanded"] }
                - { id: hickory, name: Hickory (shagbark), janka: 1880, sg: 0.72, cr: 0.00259, ct: 0.00411, notes: ["Very hard and tough, hard on edges", "Moves a lot — leave extra room in panels"] }
                - { id: white-pine, name: Eastern white pine, janka: 380, sg: 0.35, cr: 0.00071, ct: 0.00212, notes: ["Very stable for a softwood", "Dents easily; resin can bleed through finish — seal knots with shellac"] }
                - { id: syp, name: Southern yellow pine (loblolly), janka: 690, sg: 0.51, cr: 0.00165, ct: 0.00259, notes: ["Hard latewood / soft earlywood bands — sand carefully", "Resinous; dewaxed shellac as a sealer helps"] }
          # Shop quick reference. sections[]: {id, title, columns[], rows[[...]],
          # notes[], url, updated} — any table you like, picked from the dropdown.
          # The fraction / decimal / mm converter on top is always shown.
          - widget: shopref
            x: 0
            y: 5
            w: 12
            h: 5
            settings:
              sections:
                - id: screws
                  title: Screw pilot holes
                  columns: [Gauge, Pilot · hardwood, Pilot · softwood, Shank clearance]
                  rows:
                    - ["#6", 3/32", 5/64", 9/64"]
                    - ["#8", 7/64", 3/32", 11/64"]
                    - ["#10", 1/8", 7/64", 3/16"]
                    - ["#12", 9/64", 1/8", 7/32"]
                  notes:
                    - "Typical tapered wood screws — test on scrap; dense woods (hickory, hard maple) may need the next size up"
                - id: router
                  title: Router speed
                  columns: [Bit diameter, Max RPM]
                  rows:
                    - [Up to 1", "24,000"]
                    - [1-1/4" – 2", "18,000"]
                    - [2-1/4" – 2-1/2", "16,000"]
                    - [3" – 3-1/2", "12,000"]
                  notes:
                    - "Burning: feed faster or drop the speed; chatter or tear-out: slow down"
                - id: glue
                  title: Glue timing
                  columns: [Glue, Open / working, Clamp, Full cure, Min temp]
                  rows:
                    - [Titebond Original, "~5 min", "30–60 min", 24 h, "50°F"]
                    - [Titebond II, "~5 min", "30–60 min", 24 h, "55°F"]
                    - [Titebond III, "~8 min", "30–60 min", 24 h, "47°F"]
                    - [Gorilla Wood Glue (PVA), "—", "20–30 min", 24 h, "55°F"]
                    - [Gorilla Original (PU), "—", "1–2 h", 24 h, "40°F"]
                    - [West System 105/205, "60–70 min (thin film, 72°F)", until cured, see TDS, "40°F"]
                  notes:
                    - "Clamp times are for unstressed joints; wait the full cure before stressing or machining"
                    - "Gorilla and West System from the makers' product pages (2026-11). Titebond is typical published data — titebond.com was down when this was seeded; confirm there."
                  updated: 2026-11
                - id: finish
                  title: Finish timing
                  columns: [Finish, Recoat, Light use, Full cure]
                  rows:
                    - [Oil-based poly, "12–24 h", 48 h, "~30 days"]
                    - [Water-based poly, "2–3 h", 24 h, "~7–21 days"]
                    - [Shellac, "1–2 h", same day, few days]
                    - [Lacquer (nitro), "30–60 min", few hours, "~1–2 weeks"]
                    - [Danish oil / oil-varnish, "6–8 h (wipe off after ~15 min)", 72 h, "~30 days"]
                  notes:
                    - "Typical at ~70°F / 50% RH. Cold or humid shop: longer. Follow the can — it wins over this table."
          # NC game lands: rules per land (15A NCAC 10D .02xx, linked per land) plus
          # that land's deer/bear dates. A land that spans several deer/bear zones gets
          # one entry per county group, since dates differ by zone. "7 days/week" lands
          # allow Sunday hunting, "6 days/week" lands do not. Statewide seasons (no
          # zones) are in settings.seasons, shown as their own Statewide section. A season can
          # carry caveat (+ optional caveat_from date): once open and past that date it shows
          # amber with a (!) button that reveals the text. Hand-curated:
          # re-check against the NCWRC sheet and each rule every August 1, then bump
          # valid_through.
      - id: hunting
        title: Hunting
        widgets:
          - widget: gamelands
            x: 0
            y: 0
            w: 5
            h: 8
            settings:
              title: GAMELANDS · NC
              source: https://www.ncwildlife.gov/hunting/where-hunt-shoot/game-lands-maps
              default: harris-wake
              seasons_url: https://www.ncwildlife.gov/regulations/2026-2027-season-dates-glance
              statewide_url: https://www.ncwildlife.gov/hunt/fishing-hunting-trapping-regulations
              valid_through: "2027-06-30"
              lands:
                - id: harris-wake
                  name: "Harris · Wake, Harnett"
                  url: "http://reports.oah.state.nc.us/ncac/title%2015a%20-%20environmental%20quality/chapter%2010%20-%20wildlife%20resources%20and%20water%20safety/subchapter%20d/15a%20ncac%2010d%20.0233.html"
                  zone: "Northeastern (Wake) / Southeastern (Harnett)"
                  days: "7 days/week"
                  sunday: true
                  permit: "Turkey by permit (not archery zones)"
                  updated: "2026-11"
                  seasons:
                    - { name: "Deer (Archery)", icon: "🏹", start: "2026-09-12", end: "2027-01-01", caveat_from: "2026-10-03", caveat: "The bow-only window ended Oct 2. Archery equipment stays legal through the blackpowder and gun seasons, but firearms hunters share the woods from then on." }
                    - { name: "Deer (Blackpowder)", icon: "💥", start: "2026-10-03", end: "2027-01-01", caveat_from: "2026-10-17", caveat: "The blackpowder-only window ended Oct 16. Muzzleloaders stay legal during the gun season, alongside modern firearms." }
                    - { name: "Deer (Gun)", icon: "🦌", start: "2026-10-17", end: "2027-01-01", caveat: "On this game land, antlerless deer may be taken only Oct 17 – Oct 30 (first open day through the 2nd Friday after). Outside that window, antlered deer only." }
                    - { name: "Black Bear", icon: "🐻", start: "2026-10-17", end: "2027-01-01" }
                  rules:
                    - "Deer: antlered or antlerless from the first open day of the visible-antlers season through the 2nd Friday after"
                    - "Waterfowl (posted impoundments): Tue/Sat, opening and closing days, Thanksgiving, Christmas, New Year's, MLK Day"
                    - "No permanent hunting blinds"
                    - "Bicycles restricted (hunters in the act of hunting exempt)"
                    - "No horseback riding or target shooting"
                - id: harris-chatham
                  name: "Harris · Chatham"
                  url: "http://reports.oah.state.nc.us/ncac/title%2015a%20-%20environmental%20quality/chapter%2010%20-%20wildlife%20resources%20and%20water%20safety/subchapter%20d/15a%20ncac%2010d%20.0233.html"
                  zone: "Central"
                  days: "7 days/week"
                  sunday: true
                  permit: "Turkey by permit (not archery zones)"
                  updated: "2026-11"
                  seasons:
                    - { name: "Deer (Archery)", icon: "🏹", start: "2026-09-12", end: "2027-01-01", caveat_from: "2026-10-31", caveat: "The bow-only window ended Oct 30. Archery equipment stays legal through the blackpowder and gun seasons, but firearms hunters share the woods from then on." }
                    - { name: "Deer (Blackpowder)", icon: "💥", start: "2026-10-31", end: "2027-01-01", caveat_from: "2026-11-14", caveat: "The blackpowder-only window ended Nov 13. Muzzleloaders stay legal during the gun season, alongside modern firearms." }
                    - { name: "Deer (Gun)", icon: "🦌", start: "2026-11-14", end: "2027-01-01", caveat: "On this game land, antlerless deer may be taken only Nov 14 – Nov 27 (first open day through the 2nd Friday after). Outside that window, antlered deer only." }
                    - { name: "Black Bear", icon: "🐻", start: "2026-11-14", end: "2027-01-01" }
                  rules:
                    - "Deer: antlered or antlerless from the first open day of the visible-antlers season through the 2nd Friday after"
                    - "Waterfowl (posted impoundments): Tue/Sat, opening and closing days, Thanksgiving, Christmas, New Year's, MLK Day"
                    - "No permanent hunting blinds"
                    - "Bicycles restricted (hunters in the act of hunting exempt)"
                    - "No horseback riding or target shooting"
                - id: jordan-chatham
                  name: "Jordan · Chatham, Durham, Orange"
                  url: "http://reports.oah.state.nc.us/ncac/title%2015a%20-%20environmental%20quality/chapter%2010%20-%20wildlife%20resources%20and%20water%20safety/subchapter%20d/15a%20ncac%2010d%20.0240.html"
                  zone: "Central"
                  days: "6 days/week"
                  sunday: false
                  permit: "Turkey by permit (not archery zones)"
                  updated: "2026-11"
                  seasons:
                    - { name: "Deer (Archery)", icon: "🏹", start: "2026-09-12", end: "2027-01-01", caveat_from: "2026-10-31", caveat: "The bow-only window ended Oct 30. Archery equipment stays legal through the blackpowder and gun seasons, but firearms hunters share the woods from then on." }
                    - { name: "Deer (Blackpowder)", icon: "💥", start: "2026-10-31", end: "2027-01-01", caveat_from: "2026-11-14", caveat: "The blackpowder-only window ended Nov 13. Muzzleloaders stay legal during the gun season, alongside modern firearms." }
                    - { name: "Deer (Gun)", icon: "🦌", start: "2026-11-14", end: "2027-01-01" }
                    - { name: "Black Bear", icon: "🐻", start: "2026-11-14", end: "2027-01-01" }
                  rules:
                    - "Deer (either sex) on open days of the All Lawful Weapons season"
                    - "Waterfowl: Mon/Wed/Sat, opening and closing days, Thanksgiving, Christmas, New Year's"
                    - "Horseback only on posted areas (American Tobacco Trail, equestrian trails); 16+ need a game land license off the ATT"
                    - "Bicycles restricted to designated areas (hunters in the act of hunting exempt)"
                    - "Camping only on posted areas"
                    - "No target shooting"
                - id: jordan-wake
                  name: "Jordan · Wake"
                  url: "http://reports.oah.state.nc.us/ncac/title%2015a%20-%20environmental%20quality/chapter%2010%20-%20wildlife%20resources%20and%20water%20safety/subchapter%20d/15a%20ncac%2010d%20.0240.html"
                  zone: "Northeastern"
                  days: "6 days/week"
                  sunday: false
                  permit: "Turkey by permit (not archery zones)"
                  updated: "2026-11"
                  seasons:
                    - { name: "Deer (Archery)", icon: "🏹", start: "2026-09-12", end: "2027-01-01", caveat_from: "2026-10-03", caveat: "The bow-only window ended Oct 2. Archery equipment stays legal through the blackpowder and gun seasons, but firearms hunters share the woods from then on." }
                    - { name: "Deer (Blackpowder)", icon: "💥", start: "2026-10-03", end: "2027-01-01", caveat_from: "2026-10-17", caveat: "The blackpowder-only window ended Oct 16. Muzzleloaders stay legal during the gun season, alongside modern firearms." }
                    - { name: "Deer (Gun)", icon: "🦌", start: "2026-10-17", end: "2027-01-01" }
                    - { name: "Black Bear", icon: "🐻", start: "2026-10-17", end: "2027-01-01" }
                  rules:
                    - "Deer (either sex) on open days of the All Lawful Weapons season"
                    - "Waterfowl: Mon/Wed/Sat, opening and closing days, Thanksgiving, Christmas, New Year's"
                    - "Horseback only on posted areas (American Tobacco Trail, equestrian trails); 16+ need a game land license off the ATT"
                    - "Bicycles restricted to designated areas (hunters in the act of hunting exempt)"
                    - "Camping only on posted areas"
                    - "No target shooting"
                - id: butner-falls-durham
                  name: "Butner-Falls of Neuse · Durham, Granville"
                  url: "http://reports.oah.state.nc.us/ncac/title%2015a%20-%20environmental%20quality/chapter%2010%20-%20wildlife%20resources%20and%20water%20safety/subchapter%20d/15a%20ncac%2010d%20.0211.html"
                  zone: "Central"
                  days: "6 days/week"
                  sunday: false
                  permit: "Turkey by permit (not archery zones); special permit for posted impoundment waterfowl after Nov 1"
                  updated: "2026-11"
                  seasons:
                    - { name: "Deer (Archery)", icon: "🏹", start: "2026-09-12", end: "2027-01-01", caveat_from: "2026-10-31", caveat: "The bow-only window ended Oct 30. Archery equipment stays legal through the blackpowder and gun seasons, but firearms hunters share the woods from then on." }
                    - { name: "Deer (Blackpowder)", icon: "💥", start: "2026-10-31", end: "2027-01-01", caveat_from: "2026-11-14", caveat: "The blackpowder-only window ended Nov 13. Muzzleloaders stay legal during the gun season, alongside modern firearms." }
                    - { name: "Deer (Gun)", icon: "🦌", start: "2026-11-14", end: "2027-01-01", caveat: "On this game land, antlerless deer may be taken only Nov 14 – Nov 27 (first open day through the 2nd Friday after). Outside that window, antlered deer only." }
                    - { name: "Black Bear", icon: "🐻", start: "2026-11-14", end: "2027-01-01" }
                  rules:
                    - "Deer (either sex): first open day of the All Lawful Weapons season through the 2nd Friday after"
                    - "Waterfowl: Tue/Thu/Sat, opening and closing days, Thanksgiving, Christmas, New Year's, MLK Day"
                    - "No dogs for deer west of NC 50 and south of Falls Lake"
                    - "Bicycles restricted to designated areas (hunters in the act of hunting exempt)"
                    - "Camping on posted areas; Mountains-to-Sea Trail camp area year-round, 2 nights max, no campfires"
                    - "No horseback riding or target shooting"
                - id: butner-falls-wake
                  name: "Butner-Falls of Neuse · Wake"
                  url: "http://reports.oah.state.nc.us/ncac/title%2015a%20-%20environmental%20quality/chapter%2010%20-%20wildlife%20resources%20and%20water%20safety/subchapter%20d/15a%20ncac%2010d%20.0211.html"
                  zone: "Northeastern"
                  days: "6 days/week"
                  sunday: false
                  permit: "Turkey by permit (not archery zones); special permit for posted impoundment waterfowl after Nov 1"
                  updated: "2026-11"
                  seasons:
                    - { name: "Deer (Archery)", icon: "🏹", start: "2026-09-12", end: "2027-01-01", caveat_from: "2026-10-03", caveat: "The bow-only window ended Oct 2. Archery equipment stays legal through the blackpowder and gun seasons, but firearms hunters share the woods from then on." }
                    - { name: "Deer (Blackpowder)", icon: "💥", start: "2026-10-03", end: "2027-01-01", caveat_from: "2026-10-17", caveat: "The blackpowder-only window ended Oct 16. Muzzleloaders stay legal during the gun season, alongside modern firearms." }
                    - { name: "Deer (Gun)", icon: "🦌", start: "2026-10-17", end: "2027-01-01", caveat: "On this game land, antlerless deer may be taken only Oct 17 – Oct 30 (first open day through the 2nd Friday after). Outside that window, antlered deer only." }
                    - { name: "Black Bear", icon: "🐻", start: "2026-10-17", end: "2027-01-01" }
                  rules:
                    - "Deer (either sex): first open day of the All Lawful Weapons season through the 2nd Friday after"
                    - "Waterfowl: Tue/Thu/Sat, opening and closing days, Thanksgiving, Christmas, New Year's, MLK Day"
                    - "No dogs for deer west of NC 50 and south of Falls Lake"
                    - "Bicycles restricted to designated areas (hunters in the act of hunting exempt)"
                    - "Camping on posted areas; Mountains-to-Sea Trail camp area year-round, 2 nights max, no campfires"
                    - "No horseback riding or target shooting"
                - id: chatham
                  name: "Chatham"
                  url: "http://reports.oah.state.nc.us/ncac/title%2015a%20-%20environmental%20quality/chapter%2010%20-%20wildlife%20resources%20and%20water%20safety/subchapter%20d/15a%20ncac%2010d%20.0216.html"
                  zone: "Central"
                  days: "7 days/week"
                  sunday: true
                  updated: "2026-11"
                  seasons:
                    - { name: "Deer (Archery)", icon: "🏹", start: "2026-09-12", end: "2027-01-01", caveat_from: "2026-10-31", caveat: "The bow-only window ended Oct 30. Archery equipment stays legal through the blackpowder and gun seasons, but firearms hunters share the woods from then on." }
                    - { name: "Deer (Blackpowder)", icon: "💥", start: "2026-10-31", end: "2027-01-01", caveat_from: "2026-11-14", caveat: "The blackpowder-only window ended Nov 13. Muzzleloaders stay legal during the gun season, alongside modern firearms." }
                    - { name: "Deer (Gun)", icon: "🦌", start: "2026-11-14", end: "2027-01-01", caveat: "On this game land, antlerless deer may be taken only Nov 14 – Nov 27 (first open day through the 2nd Friday after). Outside that window, antlered deer only." }
                    - { name: "Black Bear", icon: "🐻", start: "2026-11-14", end: "2027-01-01" }
                  rules:
                    - "Deer: antlered or antlerless from the first open day of the visible-antlers season through the 2nd Friday after"
                    - "Horseback: 7 days May 16 to Aug 31, Sundays only Sep 1 to May 15"
                    - "Bicycles restricted (hunters in the act of hunting exempt)"
                    - "No target shooting"
                - id: lee
                  name: "Lee"
                  url: "http://reports.oah.state.nc.us/ncac/title%2015a%20-%20environmental%20quality/chapter%2010%20-%20wildlife%20resources%20and%20water%20safety/subchapter%20d/15a%20ncac%2010d%20.0245.html"
                  zone: "Central"
                  days: "7 days/week"
                  sunday: true
                  updated: "2026-11"
                  seasons:
                    - { name: "Deer (Archery)", icon: "🏹", start: "2026-09-12", end: "2027-01-01", caveat_from: "2026-10-31", caveat: "The bow-only window ended Oct 30. Archery equipment stays legal through the blackpowder and gun seasons, but firearms hunters share the woods from then on." }
                    - { name: "Deer (Blackpowder)", icon: "💥", start: "2026-10-31", end: "2027-01-01", caveat_from: "2026-11-14", caveat: "The blackpowder-only window ended Nov 13. Muzzleloaders stay legal during the gun season, alongside modern firearms." }
                    - { name: "Deer (Gun)", icon: "🦌", start: "2026-11-14", end: "2027-01-01", caveat: "On this game land, antlerless deer may be taken only Nov 14 – Nov 27 (first open day through the 2nd Friday after). Outside that window, antlered deer only." }
                    - { name: "Black Bear", icon: "🐻", start: "2026-11-14", end: "2027-01-01" }
                  rules:
                    - "Deer: antlered or antlerless from the first open day of the visible-antlers season through the 2nd Friday after"
                    - "Bicycles restricted (hunters in the act of hunting exempt)"
                    - "No target shooting"
                - id: uwharrie
                  name: "Uwharrie"
                  url: "http://reports.oah.state.nc.us/ncac/title%2015a%20-%20environmental%20quality/chapter%2010%20-%20wildlife%20resources%20and%20water%20safety/subchapter%20d/15a%20ncac%2010d%20.0286.html"
                  zone: "Central (Davidson, Montgomery, Randolph)"
                  days: "7 days/week"
                  sunday: true
                  updated: "2026-11"
                  seasons:
                    - { name: "Deer (Archery)", icon: "🏹", start: "2026-09-12", end: "2027-01-01", caveat_from: "2026-10-31", caveat: "The bow-only window ended Oct 30. Archery equipment stays legal through the blackpowder and gun seasons, but firearms hunters share the woods from then on." }
                    - { name: "Deer (Blackpowder)", icon: "💥", start: "2026-10-31", end: "2027-01-01", caveat_from: "2026-11-14", caveat: "The blackpowder-only window ended Nov 13. Muzzleloaders stay legal during the gun season, alongside modern firearms." }
                    - { name: "Deer (Gun)", icon: "🦌", start: "2026-11-14", end: "2027-01-01", caveat: "On this game land, antlerless deer may be taken only Nov 14 – Nov 27 (first open day through the 2nd Friday after). Outside that window, antlered deer only." }
                    - { name: "Black Bear", icon: "🐻", start: "2026-11-14", end: "2027-01-01" }
                  rules:
                    - "Deer (either sex): first open day of the visible-antlers season through the 2nd Friday after"
                    - "Waterfowl (posted impoundment): Mon/Wed/Sat, opening and closing days, Thanksgiving, Christmas, New Year's, MLK Day"
                    - "No target shooting except at the Flintlock Valley Shooting Range"
                - id: pisgah-western-zone
                  name: "Pisgah · Western zone"
                  url: "http://reports.oah.state.nc.us/ncac/title%2015a%20-%20environmental%20quality/chapter%2010%20-%20wildlife%20resources%20and%20water%20safety/subchapter%20d/15a%20ncac%2010d%20.0260.html"
                  zone: "Western (Avery, Buncombe, Burke, Caldwell, Haywood, Henderson, Madison, McDowell, Mitchell, Transylvania, Yancey)"
                  days: "7 days/week"
                  sunday: true
                  updated: "2026-11"
                  seasons:
                    - { name: "Deer (Archery)", icon: "🏹", start: "2026-09-12", end: "2027-01-01", caveat_from: "2026-11-14", caveat: "The bow-only window ended Nov 13. Archery equipment stays legal through the blackpowder and gun seasons, but firearms hunters share the woods from then on." }
                    - { name: "Deer (Blackpowder)", icon: "💥", start: "2026-11-14", end: "2027-01-01", caveat_from: "2026-11-28", caveat: "The blackpowder-only window ended Nov 27. Muzzleloaders stay legal during the gun season, alongside modern firearms." }
                    - { name: "Deer (Gun)", icon: "🦌", start: "2026-11-28", end: "2027-01-01", caveat: "On this game land, deer of either sex may be taken only on Nov 28 (the first open Saturday of the gun season). Outside that day, antlered deer only." }
                    - { name: "Black Bear (1st)", icon: "🐻", start: "2026-10-03", end: "2026-11-21" }
                    - { name: "Black Bear (2nd)", icon: "🐻", start: "2026-12-12", end: "2027-01-01" }
                  rules:
                    - "Deer (either sex): the first open Saturday of the visible-antlers season only"
                    - "Horseback riding prohibited on the Black Bear, Linville River and Little Tablerock tracts"
                    - "Bicycles restricted to designated trails on the Linville River tract (hunters in the act of hunting exempt)"
                    - "Lutz Tract (Caldwell Co.): no alcohol or fires; entry only to hunt, fish, trap, or use posted trails and parking"
                    - "No target shooting on the Black Bear, Linville River and Little Tablerock tracts"
                - id: pisgah-watauga
                  name: "Pisgah · Watauga"
                  url: "http://reports.oah.state.nc.us/ncac/title%2015a%20-%20environmental%20quality/chapter%2010%20-%20wildlife%20resources%20and%20water%20safety/subchapter%20d/15a%20ncac%2010d%20.0260.html"
                  zone: "Northwestern (Watauga)"
                  days: "7 days/week"
                  sunday: true
                  updated: "2026-11"
                  seasons:
                    - { name: "Deer (Archery)", icon: "🏹", start: "2026-09-12", end: "2027-01-01", caveat_from: "2026-11-07", caveat: "The bow-only window ended Nov 6. Archery equipment stays legal through the blackpowder and gun seasons, but firearms hunters share the woods from then on." }
                    - { name: "Deer (Blackpowder)", icon: "💥", start: "2026-11-07", end: "2027-01-01", caveat_from: "2026-11-21", caveat: "The blackpowder-only window ended Nov 20. Muzzleloaders stay legal during the gun season, alongside modern firearms." }
                    - { name: "Deer (Gun)", icon: "🦌", start: "2026-11-21", end: "2027-01-01", caveat: "On this game land, deer of either sex may be taken only on Nov 21 (the first open Saturday of the gun season). Outside that day, antlered deer only." }
                    - { name: "Black Bear (1st)", icon: "🐻", start: "2026-10-03", end: "2026-11-21" }
                    - { name: "Black Bear (2nd)", icon: "🐻", start: "2026-12-12", end: "2027-01-01" }
                  rules:
                    - "Deer (either sex): the first open Saturday of the visible-antlers season only"
                    - "Horseback riding prohibited on the Black Bear, Linville River and Little Tablerock tracts"
                    - "Bicycles restricted to designated trails on the Linville River tract (hunters in the act of hunting exempt)"
                    - "Lutz Tract (Caldwell Co.): no alcohol or fires; entry only to hunt, fish, trap, or use posted trails and parking"
                    - "No target shooting on the Black Bear, Linville River and Little Tablerock tracts"
                - id: sandy-mush
                  name: "Sandy Mush"
                  url: "http://reports.oah.state.nc.us/ncac/title%2015a%20-%20environmental%20quality/chapter%2010%20-%20wildlife%20resources%20and%20water%20safety/subchapter%20d/15a%20ncac%2010d%20.0273.html"
                  zone: "Western (Buncombe, Madison)"
                  days: "3 days/week: Mon, Wed, Sat + holidays"
                  sunday: false
                  permit: "Dove hunting by permit (opening day through the 2nd Saturday)"
                  updated: "2026-11"
                  seasons:
                    - { name: "Deer (Archery)", icon: "🏹", start: "2026-09-12", end: "2027-01-01", caveat_from: "2026-11-14", caveat: "The bow-only window ended Nov 13. Archery equipment stays legal through the blackpowder and gun seasons, but firearms hunters share the woods from then on." }
                    - { name: "Deer (Blackpowder)", icon: "💥", start: "2026-11-14", end: "2027-01-01", caveat_from: "2026-11-28", caveat: "The blackpowder-only window ended Nov 27. Muzzleloaders stay legal during the gun season, alongside modern firearms." }
                    - { name: "Deer (Gun)", icon: "🦌", start: "2026-11-28", end: "2027-01-01", caveat: "On this game land, deer of either sex may be taken only on Nov 28 (the first open Saturday of the gun season). Outside that day, antlered deer only." }
                    - { name: "Black Bear (1st)", icon: "🐻", start: "2026-10-03", end: "2026-11-21" }
                    - { name: "Black Bear (2nd)", icon: "🐻", start: "2026-12-12", end: "2027-01-01" }
                  rules:
                    - "Deer (either sex): the first open Saturday of the visible-antlers season only"
                    - "Open days: Mon, Wed, Sat, Thanksgiving, Christmas, Veterans Day, MLK Day, New Year's (not when a holiday falls on Sunday)"
                    - "Horseback riding: designated trails only May 16 to Aug 31, prohibited Sep 1 to May 15"
                    - "Dog training only on Mon, Wed, Sat"
                    - "No target shooting"
              seasons:   # statewide, no zones
                - { name: "Wild Turkey (Spring)", icon: "🦃", start: "2027-04-17", end: "2027-05-15" }
                - { name: "Squirrel", icon: "🐿️", start: "2026-10-12", end: "2027-02-28" }
                - { name: "Rabbit", icon: "🐇", start: "2026-10-12", end: "2027-02-28" }
                - { name: "Bobwhite Quail", icon: "🐦", start: "2026-11-21", end: "2027-02-28" }
                - { name: "Ruffed Grouse", icon: "🪶", start: "2026-10-12", end: "2027-02-28" }
                - { name: "Raccoon / Opossum", icon: "🦝", start: "2026-10-12", end: "2027-02-28" }
                - { name: "Mourning Dove", icon: "🕊️", start: "2026-09-05", end: "2027-01-30", windows: [{ start: "2026-09-05", end: "2026-10-10" }, { start: "2026-11-07", end: "2026-11-28" }, { start: "2026-12-16", end: "2027-01-30" }] }
                - { name: "Ducks", icon: "🦆", start: "2026-10-15", end: "2027-01-30", note: "inland zone", windows: [{ start: "2026-10-15", end: "2026-10-17" }, { start: "2026-11-07", end: "2026-11-28" }, { start: "2026-12-18", end: "2027-01-30" }] }
                - { name: "Canada Goose", icon: "🪿", start: "2026-10-15", end: "2027-02-06", note: "resident zone", windows: [{ start: "2026-10-15", end: "2026-10-24" }, { start: "2026-11-07", end: "2026-12-05" }, { start: "2026-12-17", end: "2027-02-06" }] }
                - { name: "Light Geese", icon: "🪿", start: "2026-11-07", end: "2027-03-10" }
                - { name: "Woodcock", icon: "🌰", start: "2026-12-10", end: "2027-01-30" }
          # NC hunting regulations quick reference. Hand-curated from 15A NCAC 10B (deer,
          # bear, turkey, small game), G.S. 103-2 and 113-291.1 (Sunday, hours, methods) and
          # the NCWRC 2026-27 migratory game bird proclamation (dove, woodcock, ducks,
          # geese). Each species links to its source. Season dates live in the gamelands
          # panel; this panel is limits, methods and reporting. Re-check every August 1,
          # then bump valid_through.
          - widget: regs
            x: 0
            y: 8
            w: 8
            h: 4
            settings:
              title: REGULATIONS · NC
              source: https://www.ncwildlife.gov/hunt/fishing-hunting-trapping-regulations
              default: deer
              valid_through: "2027-06-30"
              species:
                - id: general
                  name: "All game"
                  icon: "📋"
                  url: "http://reports.oah.state.nc.us/ncac/title%2015a%20-%20environmental%20quality/chapter%2010%20-%20wildlife%20resources%20and%20water%20safety/subchapter%20b/15a%20ncac%2010b%20.0201.html"
                  updated: "2026-11"
                  facts:
                    - { label: "Hours", value: "½ hour before sunrise to ½ hour after sunset (migratory birds: ½ hour before sunrise to sunset)" }
                    - { label: "Methods", value: "Rifle, shotgun (10 gauge or smaller), bow, dogs or falconry; no rifles for turkey" }
                    - { label: "Sunday", value: "On public hunting land, firearms are legal for animals and upland birds except 9:30 AM – 12:30 PM, never within 500 yards of a place of worship, and no firearm deer hunting with dogs. Migratory birds are never legal on Sunday." }
                    - { label: "Report", value: "Big game: validate the report card before moving the animal, then register by app, online or 1-800-446-8663 before skinning, dismembering, leaving it unattended or handing it off (otherwise by noon the next day)" }
                  notes:
                    - "Nothing taken from a vehicle that is moving, has the engine running or has its passenger area occupied (mobility exceptions apply)"
                    - "No artificial light, electronic or recorded calls, nets, traps, snares or fire unless a rule or statute allows it"
                    - "No wild birds with bait; no turkey within 300 yards of bait until 10 days after it is gone"
                    - "Cervid urine, blood and gland lures are restricted (CWD): only specific synthetic or certified products are legal"
                - id: deer
                  name: "Deer"
                  icon: "🦌"
                  url: "http://reports.oah.state.nc.us/ncac/title%2015a%20-%20environmental%20quality/chapter%2010%20-%20wildlife%20resources%20and%20water%20safety/subchapter%20b/15a%20ncac%2010b%20.0203.html"
                  updated: "2026-11"
                  facts:
                    - { label: "Bag", value: "6 per season: up to 2 with visible antlers and 4 antlerless" }
                    - { label: "Methods", value: "Archery season: archery equipment only. Blackpowder season: blackpowder firearms and archery. Gun (all lawful weapons) season: any lawful weapon, bows included" }
                    - { label: "Report", value: "Big game: validate the report card before moving the animal, then register by app, online or 1-800-446-8663 before skinning, dismembering, leaving it unattended or handing it off (otherwise by noon the next day)" }
                  notes:
                    - "Youth days (under 16, all lawful weapons): Sep 26–27 statewide, plus Thanksgiving Day and the Friday after (Nov 26–27) in the western mountain counties"
                    - "Urban archery: Jan 9 – Feb 14, 2027 in participating cities; archery only, and not on game lands inside a city"
                    - "On game lands the antlerless window comes from that land's own rule (see the gamelands panel)"
                    - "Where dogs are regulated, none during blackpowder or urban seasons, except one leashed dog to retrieve a deer"
                    - "CWD Management Area counties have their own seasons (rule .0502)"
                - id: bear
                  name: "Black bear"
                  icon: "🐻"
                  url: "http://reports.oah.state.nc.us/ncac/title%2015a%20-%20environmental%20quality/chapter%2010%20-%20wildlife%20resources%20and%20water%20safety/subchapter%20b/15a%20ncac%2010b%20.0202.html"
                  updated: "2026-11"
                  facts:
                    - { label: "Bag", value: "1 per day, 1 possession, 1 per season" }
                    - { label: "Methods", value: "Rifle, shotgun or bow; bait allowed during the season in the listed counties (natural, unprocessed grain, fruit, nut or vegetable only)" }
                    - { label: "Report", value: "Big game: validate the report card before moving the animal, then register by app, online or 1-800-446-8663 before skinning, dismembering, leaving it unattended or handing it off (otherwise by noon the next day)" }
                  notes:
                    - "Never take a cub, or a female with a cub at her side"
                    - "Illegal as bait: processed food, honey, sugar, syrup, peanut butter, grease, salt, animal parts, scent sprays or powders; never take a bear while it is eating bait"
                    - "No dogs for bear in: Alamance (south of I-85), Anson (west of NC 742), Cabarrus, Chatham, Davie, Davidson, Forsyth, Gaston, Guilford, Lee, Lincoln, Mecklenburg, Montgomery, Orange (south of I-85), Randolph, Rockingham, Rowan, Stanly, Union, Wake (south of NC 98)"
                    - "Piedmont counties: open with the deer all-lawful-weapons season. Mountain counties: a split season with a gap"
                    - "Closed on posted Bear Management Areas except by permit"
                - id: turkey
                  name: "Wild turkey"
                  icon: "🦃"
                  url: "http://reports.oah.state.nc.us/ncac/title%2015a%20-%20environmental%20quality/chapter%2010%20-%20wildlife%20resources%20and%20water%20safety/subchapter%20b/15a%20ncac%2010b%20.0209.html"
                  updated: "2026-11"
                  facts:
                    - { label: "Bag", value: "1 per day, 2 possession, 2 per season; bearded or male turkeys only" }
                    - { label: "Methods", value: "Shotgun or archery; no rifles; no electronic or recorded calls" }
                    - { label: "Report", value: "Turkey is big game: validate and register like deer" }
                  notes:
                    - "Youth-only weekend (under 16): Apr 10–11, 2027, limit 1"
                    - "Not within 300 yards of bait until 10 days after the bait is gone"
                    - "Many game lands require a permit for turkey; check the land's rule (gamelands panel)"
                - id: squirrel
                  name: "Squirrel"
                  icon: "🐿️"
                  url: "http://reports.oah.state.nc.us/ncac/title%2015a%20-%20environmental%20quality/chapter%2010%20-%20wildlife%20resources%20and%20water%20safety/subchapter%20b/15a%20ncac%2010b%20.0206.html"
                  updated: "2026-11"
                  facts:
                    - { label: "Bag", value: "Gray and red: 8 per day combined, no possession or season limit. Fox squirrel: 1 per day, 2 possession, 10 per season" }
                    - { label: "Methods", value: "Rifle, shotgun or bow; blunt arrowheads are legal on small game" }
                    - { label: "Hours", value: "½ hour before sunrise to ½ hour after sunset" }
                  notes:
                    - "Gray squirrel also has a spring season: May 17–31, 2027"
                    - "Fox squirrel closes Jan 31, 2027 (gray and red close Feb 28)"
                - id: rabbit
                  name: "Rabbit"
                  icon: "🐇"
                  url: "http://reports.oah.state.nc.us/ncac/title%2015a%20-%20environmental%20quality/chapter%2010%20-%20wildlife%20resources%20and%20water%20safety/subchapter%20b/15a%20ncac%2010b%20.0207.html"
                  updated: "2026-11"
                  facts:
                    - { label: "Bag", value: "5 per day; no possession or season limit" }
                    - { label: "Methods", value: "Rifle, shotgun, bow or dogs; box-traps are also allowed in season" }
                    - { label: "Hours", value: "½ hour before sunrise to ½ hour after sunset" }
                  notes:
                    - "A hunting license serves as the transportation permit for live box-trapped rabbits"
                - id: quail
                  name: "Bobwhite quail"
                  icon: "🐦"
                  url: "http://reports.oah.state.nc.us/ncac/title%2015a%20-%20environmental%20quality/chapter%2010%20-%20wildlife%20resources%20and%20water%20safety/subchapter%20b/15a%20ncac%2010b%20.0208.html"
                  updated: "2026-11"
                  facts:
                    - { label: "Bag", value: "6 per day, 12 possession; no season limit" }
                    - { label: "Methods", value: "Rifle, shotgun, bow, dogs or falconry" }
                    - { label: "Hours", value: "½ hour before sunrise to ½ hour after sunset" }
                  notes:
                    - "Season opens the Saturday before Thanksgiving"
                - id: grouse
                  name: "Ruffed grouse"
                  icon: "🪶"
                  url: "http://reports.oah.state.nc.us/ncac/title%2015a%20-%20environmental%20quality/chapter%2010%20-%20wildlife%20resources%20and%20water%20safety/subchapter%20b/15a%20ncac%2010b%20.0210.html"
                  updated: "2026-11"
                  facts:
                    - { label: "Bag", value: "3 per day, 6 possession, 30 per season" }
                    - { label: "Methods", value: "Rifle, shotgun, bow, dogs or falconry" }
                    - { label: "Hours", value: "½ hour before sunrise to ½ hour after sunset" }
                  notes:
                - id: raccoon
                  name: "Raccoon & opossum"
                  icon: "🦝"
                  url: "http://reports.oah.state.nc.us/ncac/title%2015a%20-%20environmental%20quality/chapter%2010%20-%20wildlife%20resources%20and%20water%20safety/subchapter%20b/15a%20ncac%2010b%20.0205.html"
                  updated: "2026-11"
                  facts:
                    - { label: "Bag", value: "Raccoon: 3 per day, no possession or season limit. Opossum: no limit" }
                    - { label: "Methods", value: "Rifle, shotgun, bow or dogs" }
                    - { label: "Season", value: "Opens at sunrise on the Monday nearest Oct 15" }
                  notes:
                    - "Do not carry axes or saws while hunting them"
                - id: dove
                  name: "Dove"
                  icon: "🕊️"
                  url: "https://www.ncwildlife.gov/media/5176/download?attachment="
                  updated: "2026-11"
                  facts:
                    - { label: "Bag", value: "15 per day (mourning and white-winged combined), 45 possession" }
                    - { label: "Methods", value: "Shotgun plugged to 3 shells; no rifles" }
                    - { label: "Hours", value: "½ hour before sunrise to sunset" }
                  notes:
                    - "2026-27 segments: Sep 5 – Oct 10, Nov 7 – 28, Dec 16 – Jan 30"
                    - "No migratory bird hunting on Sundays, by any method"
                    - "No baiting: nothing taken on or within 300 yards of exposed grain, salt or feed (standing or flooded crops and normal farming are OK)"
                    - "Falconry: 3 per day, 9 possession, within the regular bag"
                - id: woodcock
                  name: "Woodcock"
                  icon: "🌰"
                  url: "https://www.ncwildlife.gov/media/5176/download?attachment="
                  updated: "2026-11"
                  facts:
                    - { label: "Bag", value: "3 per day, 9 possession" }
                    - { label: "Methods", value: "Shotgun plugged to 3 shells; no rifles" }
                    - { label: "Hours", value: "½ hour before sunrise to sunset" }
                  notes:
                    - "2026-27 season: Dec 10 – Jan 30"
                    - "No migratory bird hunting on Sundays, by any method"
                    - "No baiting: nothing taken on or within 300 yards of exposed grain, salt or feed (standing or flooded crops and normal farming are OK)"
                    - "Falconry: 3 per day, 9 possession, within the regular bag"
                - id: ducks
                  name: "Ducks"
                  icon: "🦆"
                  url: "https://www.ncwildlife.gov/media/5176/download?attachment="
                  updated: "2026-11"
                  facts:
                    - { label: "Bag", value: "6 ducks per day, 18 possession, in total: max 4 mallards (2 hens), 3 wood ducks, 3 pintails, 2 redheads, 2 canvasbacks, 2 black ducks, 1 mottled duck, 1 fulvous whistling duck. Scaup: 1 before Jan 8, 2 from then on" }
                    - { label: "Also", value: "Mergansers 5 (max 2 hooded). Coots 15. Sea ducks: 4 total (max 3 scoters, 3 eiders with 1 hen, or 3 long-tailed), counted within the 6" }
                    - { label: "Methods", value: "Shotgun plugged to 3 shells; no rifles; no sinkboxes or low floating devices" }
                    - { label: "Hours", value: "½ hour before sunrise to sunset" }
                  notes:
                    - "Inland zone: Oct 15–17, Nov 7–28, Dec 18 – Jan 30. Coastal zone: Oct 23–24, Nov 7–28, Dec 17 – Jan 30"
                    - "Black and mottled ducks closed until Nov 21; harlequin ducks closed"
                    - "Youth and Veterans/Military days: Dec 5 and Feb 6 (statewide), same limits. Youth are 15 or under with an adult 18 or older"
                    - "Game land impoundments have their own day limits (see the land's rule)"
                    - "Tundra swan by permit only"
                    - "No migratory bird hunting on Sundays, by any method"
                    - "No baiting: nothing taken on or within 300 yards of exposed grain, salt or feed (standing or flooded crops and normal farming are OK)"
                    - "Falconry: 3 per day, 9 possession, within the regular bag"
                - id: geese
                  name: "Geese"
                  icon: "🪿"
                  url: "https://www.ncwildlife.gov/media/5176/download?attachment="
                  updated: "2026-11"
                  facts:
                    - { label: "Bag", value: "Canada and white-fronted: 5 per day in the Resident Population Zone, 2 in the Northeast Hunt Zone. Light geese (snow, Ross's): 25 per day, no possession limit. Brant: 1" }
                    - { label: "Methods", value: "Shotgun plugged to 3 shells; no rifles. After Feb 6, light geese allow unplugged guns and electronic calls" }
                    - { label: "Hours", value: "½ hour before sunrise to sunset" }
                  notes:
                    - "Resident zone: Oct 15–24, Nov 7 – Dec 5, Dec 17 – Feb 6. Northeast zone: Dec 28 – Jan 30. Light geese: Nov 7 – Mar 10. Brant: Dec 28 – Jan 30"
                    - "September Canada goose season (Sep 1–30): 15 per day; west of US 17 only, hours run to ½ hour after sunset, unplugged guns and electronic calls allowed"
                    - "No migratory bird hunting on Sundays, by any method"
                    - "No baiting: nothing taken on or within 300 yards of exposed grain, salt or feed (standing or flooded crops and normal farming are OK)"
                    - "Falconry: 3 per day, 9 possession, within the regular bag"
          # Official NCWRC PDF map per gameland, proxied + cached by the server. Follows the
          # gamelands panel's selection, so each id here must match a gamelands land id. The
          # PDFs are indexed on the NCWRC game-lands-maps pages (piedmont / mountain / coastal);
          # urls must be https on ncwildlife.gov/.org. Several lands may share one PDF.
          - widget: maps
            x: 5
            y: 0
            w: 7
            h: 8
            settings:
              title: GAMELAND MAP · NCWRC
              source: https://www.ncwildlife.gov/hunting/where-hunt-shoot/game-lands-maps
              default: harris-wake
              maps:
                - { id: harris-wake, name: "Harris", url: "https://www.ncwildlife.gov/media/882/download" }
                - { id: harris-chatham, name: "Harris", url: "https://www.ncwildlife.gov/media/882/download" }
                - { id: jordan-chatham, name: "Jordan", url: "https://www.ncwildlife.gov/media/888/download" }
                - { id: jordan-wake, name: "Jordan", url: "https://www.ncwildlife.gov/media/888/download" }
                - { id: butner-falls-durham, name: "Butner-Falls of Neuse", url: "https://www.ncwildlife.gov/media/716/download" }
                - { id: butner-falls-wake, name: "Butner-Falls of Neuse", url: "https://www.ncwildlife.gov/media/716/download" }
                - { id: chatham, name: "Chatham", url: "https://www.ncwildlife.gov/media/879/download" }
                - { id: lee, name: "Lee", url: "https://www.ncwildlife.gov/media/886/download" }
                - { id: uwharrie, name: "Uwharrie", url: "https://www.ncwildlife.gov/media/902/download" }
                - { id: pisgah-western-zone, name: "Pisgah", url: "https://www.ncwildlife.gov/media/943/download" }
                - { id: pisgah-watauga, name: "Pisgah", url: "https://www.ncwildlife.gov/media/943/download" }
                - { id: sandy-mush, name: "Sandy Mush", url: "https://www.ncwildlife.gov/media/939/download" }
          - widget: links
            x: 8
            y: 8
            w: 4
            h: 4
            settings:
              groups:
                - name: NC Hunting
                  items:
                    - name: NCWRC Regulations
                      url: https://www.ncwildlife.gov/hunt/fishing-hunting-trapping-regulations
                      icon: "📜"
                    - name: Game Lands Maps
                      url: https://www.ncwildlife.gov/hunting/where-hunt-shoot/game-lands-maps
                      icon: "🗺️"
                    - name: Licenses (Go Outdoors NC)
                      url: https://www.gooutdoorsnorthcarolina.com
                      icon: "🪪"
                - name: onX
                  items:
                    - name: onX Hunt (web map)
                      url: https://webmap.onxmaps.com/hunt
                      icon: "🧭"
                    - name: onX Hunt (app info)
                      url: https://www.onxmaps.com/hunt
                      icon: "📲"
  home:
    widgets:
      - widget: clock
        x: 0
        y: 0
        w: 4
        h: 2
        settings:
          weather_source: open-meteo
          latitude: 43.6166
          longitude: -116.2004
          place: Boise
      - widget: metar
        x: 4
        y: 0
        w: 8
        h: 4
        settings:
          airports: [KBOI]
          show_taf: true
      - widget: links
        x: 0
        y: 2
        w: 4
        h: 3
        settings:
          groups:
            - name: Media
              items:
                - name: Outline Wiki
                  url: https://outline.themelsoms.com
                  icon: "📖"
  kids:
    widgets:
      - widget: clock
        x: 0
        y: 0
        w: 6
        h: 2
        settings:
          weather_source: open-meteo
          latitude: 43.6166
          longitude: -116.2004
          place: Boise
      - widget: links
        x: 0
        y: 2
        w: 12
        h: 3
        settings:
          groups: []
  guest:
    widgets:
      - widget: clock
        x: 0
        y: 0
        w: 6
        h: 2
        settings:
          weather_source: open-meteo
          latitude: 43.6166
          longitude: -116.2004
          place: Boise
`;

/**
 * Boot-time load: ensure a config file exists (write the default template if
 * not), read app config from it, and seed SQLite from its dashboards when the
 * database is empty. After seeding, SQLite is authoritative for dashboards.
 */
export function loadConfigAtBoot(): void {
  fs.mkdirSync(path.dirname(env.configFile), { recursive: true });
  if (!fs.existsSync(env.configFile)) {
    fs.writeFileSync(env.configFile, DEFAULT_CONFIG, "utf8");
    console.log(`[simmer] wrote default config to ${env.configFile}`);
  }
  const doc = parseYamlFile(env.configFile);
  applyAppConfig(doc);
  if (dashboardCount() === 0) {
    replaceAllDashboards(dashboardsFromYaml(doc));
    console.log(`[simmer] seeded dashboards from ${env.configFile}`);
  }
}
