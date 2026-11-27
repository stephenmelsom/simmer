<script lang="ts">
  interface Season {
    name: string;
    icon?: string;
    start: string; // "YYYY-MM-DD"
    end: string; // "YYYY-MM-DD"
    note?: string;
    // Per-zone overrides; any of start/end/note replace the base values.
    zones?: Record<string, { start?: string; end?: string; note?: string }>;
  }

  interface Zone {
    id: string;
    label: string;
  }

  type Status = "open" | "upcoming" | "closed";

  interface Row extends Season {
    status: Status;
    startDate: Date;
    endDate: Date;
  }

  let { settings }: { settings: Record<string, any> } = $props();

  let title = $derived<string>(typeof settings.title === "string" ? settings.title : "HUNTING");
  let source = $derived<string | undefined>(typeof settings.source === "string" ? settings.source : undefined);
  let seasons = $derived<Season[]>(Array.isArray(settings.seasons) ? settings.seasons : []);
  let zones = $derived<Zone[]>(
    Array.isArray(settings.zones)
      ? settings.zones.filter((z: any) => z && typeof z.id === "string" && typeof z.label === "string")
      : [],
  );

  // Selection is per-browser. Not keyed by placement id: those are reassigned on every config save.
  const ZONE_KEY = "simmer:hunting:zone";
  let storedZone = $state<string | null>(null);
  try {
    storedZone = localStorage.getItem(ZONE_KEY);
  } catch {}

  // Stored choice if still valid, else default_zone, else the first zone.
  let zone = $derived<string | undefined>(
    zones.find((z) => z.id === storedZone)?.id ??
      zones.find((z) => z.id === settings.default_zone)?.id ??
      zones[0]?.id,
  );

  function pickZone(id: string) {
    storedZone = id;
    try {
      localStorage.setItem(ZONE_KEY, id);
    } catch {}
  }

  // Parse "YYYY-MM-DD" as a local calendar date (avoids UTC-parse off-by-one).
  function parseDate(s: string): Date | null {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(s));
    if (!m) return null;
    return new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  }

  const RANK: Record<Status, number> = { open: 0, upcoming: 1, closed: 2 };

  let rows = $derived.by<Row[]>(() => {
    const today = new Date();
    const now = new Date(today.getFullYear(), today.getMonth(), today.getDate());
    const out: Row[] = [];
    for (const base of seasons) {
      const o = zone ? base.zones?.[zone] : undefined;
      const s = { ...base, ...o };
      const startDate = parseDate(s.start);
      const endDate = parseDate(s.end);
      if (!startDate || !endDate) continue;
      const status: Status = now < startDate ? "upcoming" : now > endDate ? "closed" : "open";
      out.push({ ...s, startDate, endDate, status });
    }
    return out.sort((a, b) => {
      if (RANK[a.status] !== RANK[b.status]) return RANK[a.status] - RANK[b.status];
      // Open: soonest to close first. Otherwise: soonest to open first.
      const key = a.status === "open" ? "endDate" : "startDate";
      return a[key].getTime() - b[key].getTime();
    });
  });

  let openCount = $derived(rows.filter((r) => r.status === "open").length);

  // Expired = the dates are for a past season year. Uses settings.valid_through
  // ("YYYY-MM-DD", inclusive) when set; otherwise once every season has closed.
  let expired = $derived.by(() => {
    const today = new Date();
    const now = new Date(today.getFullYear(), today.getMonth(), today.getDate());
    const v = parseDate(settings.valid_through);
    if (v) return now > v;
    return rows.length > 0 && rows.every((r) => r.status === "closed");
  });

  const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  function fmt(d: Date): string {
    return `${MONTHS[d.getMonth()]} ${d.getDate()}`;
  }
  function statusLabel(r: Row): string {
    if (r.status === "open") return "OPEN";
    if (r.status === "upcoming") return `opens ${fmt(r.startDate)}`;
    return "closed";
  }
</script>

<section class="panel" class:stale={expired}>
  <header>
    <p class="eyebrow">{title}</p>
    {#if zones.length}
      <select
        class="zone"
        aria-label="Hunting zone"
        value={zone}
        onchange={(e) => pickZone(e.currentTarget.value)}
      >
        {#each zones as z (z.id)}<option value={z.id}>{z.label}</option>{/each}
      </select>
    {/if}
    {#if expired}
      <span class="expired" title="These season dates are for a past season year. Update the config.">DATES EXPIRED</span>
    {:else}
      <span class="tally" class:live={openCount > 0}>{openCount} IN SEASON</span>
    {/if}
  </header>

  {#if !rows.length}
    <p class="state-msg">No seasons configured — add a seasons list to this widget's settings.</p>
  {:else}
    <ul>
      {#each rows as r (r.name)}
        <li class:open={r.status === "open"} class:closed={r.status === "closed"}>
          <span class="icon">
            {#if r.icon}{r.icon}{:else}<span class="mono-fallback data">{r.name.slice(0, 1).toUpperCase()}</span>{/if}
          </span>
          <span class="name">
            {r.name}
            {#if r.status === "open"}<span class="badge">OPEN</span>{/if}
            {#if r.note}<span class="note">{r.note}</span>{/if}
          </span>
          <span class="range data">{fmt(r.startDate)} – {fmt(r.endDate)}</span>
          <span
            class="dot"
            class:open={r.status === "open"}
            title={statusLabel(r)}
          ></span>
        </li>
      {/each}
    </ul>
  {/if}

  {#if source}
    <a class="source" href={source} target="_blank" rel="noreferrer">NCWRC ↗</a>
  {/if}
</section>

<style>
  .panel {
    display: flex;
    flex-direction: column;
  }

  header {
    display: flex;
    align-items: baseline;
    justify-content: space-between;
    gap: 8px;
    margin-bottom: 4px;
  }

  .eyebrow {
    margin: 0;
  }

  .tally {
    font-family: var(--font-display);
    font-size: 9px;
    font-weight: 600;
    letter-spacing: 0.18em;
    text-transform: uppercase;
    color: var(--chart-ink-dim);
    flex: none;
  }
  .expired {
    font-family: var(--font-display);
    font-size: 9px;
    font-weight: 600;
    letter-spacing: 0.16em;
    padding: 1px 6px;
    border-radius: 3px;
    color: var(--panel-black);
    background: var(--ifr);
    flex: none;
  }
  .stale ul {
    opacity: 0.55;
  }

  .tally.live {
    color: var(--vfr);
    text-shadow: 0 0 6px color-mix(in srgb, var(--vfr) 60%, transparent);
  }

  .zone {
    margin-left: auto;
    font-family: var(--font-display);
    font-size: 9px;
    font-weight: 600;
    letter-spacing: 0.14em;
    text-transform: uppercase;
    color: var(--phosphor);
    background: transparent;
    border: 1px solid color-mix(in srgb, var(--phosphor) 35%, transparent);
    border-radius: 3px;
    padding: 1px 4px;
    min-width: 0;
  }
  .zone option {
    background: var(--panel-black);
    color: var(--chart-ink);
  }

  ul {
    list-style: none;
    margin: 0;
    padding: 0;
    display: flex;
    flex-direction: column;
    gap: 2px;
    overflow-y: auto;
  }

  li {
    display: flex;
    align-items: center;
    gap: 8px;
    padding: 5px 6px;
    border-radius: 4px;
    font-size: 13px;
    color: var(--chart-ink);
  }
  li.closed {
    color: var(--chart-ink-dim);
  }
  li.open {
    background: color-mix(in srgb, var(--vfr) 12%, transparent);
    box-shadow: inset 2px 0 0 var(--vfr);
  }

  .badge {
    font-family: var(--font-display);
    font-size: 9px;
    font-weight: 600;
    letter-spacing: 0.14em;
    padding: 1px 5px;
    border-radius: 3px;
    color: var(--panel-black);
    background: var(--vfr);
    flex: none;
  }

  .icon {
    width: 18px;
    height: 18px;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    font-size: 13px;
    flex: none;
  }

  .mono-fallback {
    color: var(--phosphor);
    font-size: 12px;
  }

  .name {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    display: flex;
    align-items: baseline;
    gap: 6px;
  }

  .note {
    font-size: 10px;
    color: var(--chart-ink-dim);
    white-space: nowrap;
  }

  .range {
    margin-left: auto;
    font-size: 11px;
    color: var(--chart-ink-dim);
    flex: none;
    white-space: nowrap;
  }

  .dot {
    width: 7px;
    height: 7px;
    border-radius: 50%;
    flex: none;
    background: var(--chart-ink-dim);
  }
  .dot.open {
    background: var(--vfr);
    box-shadow: 0 0 5px var(--vfr);
  }

  .source {
    align-self: flex-end;
    margin-top: 6px;
    font-family: var(--font-display);
    font-size: 9px;
    letter-spacing: 0.16em;
    text-transform: uppercase;
    color: var(--chart-ink-dim);
  }
  .source:hover {
    color: var(--phosphor);
    text-decoration: none;
  }
</style>
