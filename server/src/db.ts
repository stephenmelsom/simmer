import Database from "better-sqlite3";
import fs from "node:fs";
import path from "node:path";
import { env } from "./env.js";

export type WidgetType = "metar" | "solar" | "links" | "clock" | "hunting" | "gamelands" | "regs" | "maps" | "flightcats" | "windy" | "grayline" | "spaceweather" | "pota" | "repeaters" | "pskreporter" | "boardfeet" | "species" | "shopref";

export interface Placement {
  id: number;
  dashboard_id: number;
  tab_id: number;
  widget: WidgetType;
  settings: Record<string, unknown>;
  grid_x: number;
  grid_y: number;
  w: number;
  h: number;
}

export interface Dashboard {
  id: number;
  name: string;
}

export interface Tab {
  id: number;
  dashboard_id: number;
  slug: string;
  title: string;
  position: number;
}

/** Slug used for the implicit tab of a dashboard that defines a flat `widgets:` list. */
export const DEFAULT_TAB_SLUG = "main";

fs.mkdirSync(path.dirname(env.dbFile), { recursive: true });

export const db = new Database(env.dbFile);
db.pragma("journal_mode = WAL");
db.pragma("foreign_keys = ON");

db.exec(`
  CREATE TABLE IF NOT EXISTS dashboards (
    id   INTEGER PRIMARY KEY,
    name TEXT NOT NULL UNIQUE
  );
  CREATE TABLE IF NOT EXISTS widget_placements (
    id            INTEGER PRIMARY KEY,
    dashboard_id  INTEGER NOT NULL REFERENCES dashboards(id) ON DELETE CASCADE,
    widget        TEXT NOT NULL,
    settings_json TEXT NOT NULL DEFAULT '{}',
    grid_x        INTEGER NOT NULL DEFAULT 0,
    grid_y        INTEGER NOT NULL DEFAULT 0,
    w             INTEGER NOT NULL DEFAULT 4,
    h             INTEGER NOT NULL DEFAULT 2
  );
  CREATE TABLE IF NOT EXISTS dashboard_tabs (
    id           INTEGER PRIMARY KEY,
    dashboard_id INTEGER NOT NULL REFERENCES dashboards(id) ON DELETE CASCADE,
    slug         TEXT NOT NULL,
    title        TEXT NOT NULL,
    position     INTEGER NOT NULL DEFAULT 0,
    UNIQUE (dashboard_id, slug)
  );
  CREATE TABLE IF NOT EXISTS sessions (
    id          TEXT PRIMARY KEY,
    sub         TEXT NOT NULL,
    name        TEXT NOT NULL,
    email       TEXT,
    groups_json TEXT NOT NULL DEFAULT '[]',
    created_at  INTEGER NOT NULL,
    expires_at  INTEGER NOT NULL
  );
`);

// Migration: tabs arrived after the first release. Add widget_placements.tab_id and
// give every existing dashboard an implicit "main" tab holding its placements.
{
  const cols = db.prepare("PRAGMA table_info(widget_placements)").all() as { name: string }[];
  if (!cols.some((c) => c.name === "tab_id")) {
    db.exec("ALTER TABLE widget_placements ADD COLUMN tab_id INTEGER REFERENCES dashboard_tabs(id) ON DELETE CASCADE");
  }
  db.transaction(() => {
    const insTab = db.prepare("INSERT INTO dashboard_tabs (dashboard_id, slug, title, position) VALUES (?, ?, 'Main', 0)");
    const hasTab = db.prepare("SELECT 1 FROM dashboard_tabs WHERE dashboard_id = ?");
    for (const d of db.prepare("SELECT id FROM dashboards").all() as { id: number }[]) {
      if (!hasTab.get(d.id)) insTab.run(d.id, DEFAULT_TAB_SLUG);
    }
    db.prepare(
      `UPDATE widget_placements
          SET tab_id = (SELECT id FROM dashboard_tabs t
                         WHERE t.dashboard_id = widget_placements.dashboard_id
                         ORDER BY position, id LIMIT 1)
        WHERE tab_id IS NULL`,
    ).run();
  })();
}

const rowToPlacement = (r: any): Placement => ({
  id: r.id,
  dashboard_id: r.dashboard_id,
  tab_id: r.tab_id,
  widget: r.widget,
  settings: JSON.parse(r.settings_json),
  grid_x: r.grid_x,
  grid_y: r.grid_y,
  w: r.w,
  h: r.h,
});

export function listDashboards(): Dashboard[] {
  return db.prepare("SELECT id, name FROM dashboards ORDER BY id").all() as Dashboard[];
}

export function getDashboardByName(name: string): Dashboard | undefined {
  return db.prepare("SELECT id, name FROM dashboards WHERE name = ?").get(name) as Dashboard | undefined;
}

export function listTabs(dashboardId: number): Tab[] {
  return db
    .prepare("SELECT id, dashboard_id, slug, title, position FROM dashboard_tabs WHERE dashboard_id = ? ORDER BY position, id")
    .all(dashboardId) as Tab[];
}

export function listTabPlacements(tabId: number): Placement[] {
  const rows = db
    .prepare("SELECT * FROM widget_placements WHERE tab_id = ? ORDER BY grid_y, grid_x, id")
    .all(tabId);
  return rows.map(rowToPlacement);
}

export function getPlacement(id: number): Placement | undefined {
  const row = db.prepare("SELECT * FROM widget_placements WHERE id = ?").get(id);
  return row ? rowToPlacement(row) : undefined;
}

export function dashboardCount(): number {
  const r = db.prepare("SELECT COUNT(*) AS n FROM dashboards").get() as { n: number };
  return r.n;
}

export interface TabInput {
  slug: string;
  title: string;
  widgets: Omit<Placement, "id" | "dashboard_id" | "tab_id">[];
}

/** Replace all dashboards + tabs + placements atomically (used by YAML import/seed). */
export function replaceAllDashboards(dashboards: { name: string; tabs: TabInput[] }[]): void {
  const tx = db.transaction(() => {
    db.prepare("DELETE FROM widget_placements").run();
    db.prepare("DELETE FROM dashboard_tabs").run();
    db.prepare("DELETE FROM dashboards").run();
    const insDash = db.prepare("INSERT INTO dashboards (name) VALUES (?)");
    const insTab = db.prepare("INSERT INTO dashboard_tabs (dashboard_id, slug, title, position) VALUES (?, ?, ?, ?)");
    const insWidget = db.prepare(
      `INSERT INTO widget_placements (dashboard_id, tab_id, widget, settings_json, grid_x, grid_y, w, h)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    );
    for (const d of dashboards) {
      const dashId = insDash.run(d.name).lastInsertRowid;
      d.tabs.forEach((t, position) => {
        const tabId = insTab.run(dashId, t.slug, t.title, position).lastInsertRowid;
        for (const wgt of t.widgets) {
          insWidget.run(dashId, tabId, wgt.widget, JSON.stringify(wgt.settings ?? {}), wgt.grid_x, wgt.grid_y, wgt.w, wgt.h);
        }
      });
    }
  });
  tx();
}
