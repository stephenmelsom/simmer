<script lang="ts">
  interface Season {
    name: string;
    icon?: string;
    start: string; // "YYYY-MM-DD"
    end: string; // "YYYY-MM-DD"
    note?: string;
    windows?: { start: string; end: string }[]; // split season: segments; start/end then span them all
    caveat?: string; // shown behind a (!) button when the season is open with conditions
    caveat_from?: string; // "YYYY-MM-DD": the caveat only applies from this date on
  }

  type Status = "open" | "upcoming" | "closed";

  interface Row extends Season {
    status: Status;
    caution: boolean; // open, but a caveat applies right now
    startDate: Date;
    endDate: Date;
  }

  interface Land {
    id: string;
    name: string;
    region?: string;
    zone?: string; // NCWRC deer zone(s), by county
    seasons?: Season[]; // zone-specific seasons for this part of the land (deer, bear)
    url?: string; // that land's rule/map page
    days?: string; // e.g. "7 days/week"
    sunday?: boolean;
    permit?: string;
    rules?: string[];
    updated?: string; // when this entry was last verified, e.g. "2026-11"
  }

  let { settings }: { settings: Record<string, any> } = $props();

  // Optional per-section source links (shown at the end of each section).
  let seasonsUrl = $derived<string | undefined>(typeof settings.seasons_url === "string" ? settings.seasons_url : undefined);
  let statewideUrl = $derived<string | undefined>(
    typeof settings.statewide_url === "string" ? settings.statewide_url : undefined,
  );

  let title = $derived<string>(typeof settings.title === "string" ? settings.title : "GAMELANDS");
  let source = $derived<string | undefined>(typeof settings.source === "string" ? settings.source : undefined);
  let lands = $derived<Land[]>(
    Array.isArray(settings.lands)
      ? settings.lands.filter((l: any) => l && typeof l.id === "string" && typeof l.name === "string")
      : [],
  );

  // Selection is per-browser. Not keyed by placement id: those are reassigned on every config save.
  const KEY = "simmer:gamelands:selected";
  let stored = $state<string | null>(null);
  try {
    stored = localStorage.getItem(KEY);
  } catch {}

  // Stored choice if still valid, else `default`, else the first land.
  let land = $derived<Land | undefined>(
    lands.find((l) => l.id === stored) ?? lands.find((l) => l.id === settings.default) ?? lands[0],
  );

  function pick(id: string) {
    stored = id;
    try {
      localStorage.setItem(KEY, id);
    } catch {}
    // Same-tab sibling widgets (maps) can't see `storage` events; tell them directly.
    window.dispatchEvent(new CustomEvent("simmer:gamelands:select", { detail: id }));
  }

  // Expired once settings.valid_through ("YYYY-MM-DD", inclusive) has passed. NC rules
  // and season dates run July 1 - June 30, so the rules shown may no longer apply.
  let expired = $derived.by(() => {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(settings.valid_through ?? ""));
    if (!m) return false;
    const today = new Date();
    const now = new Date(today.getFullYear(), today.getMonth(), today.getDate());
    return now > new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  });

  // ---- Seasons. Dates are absolute "YYYY-MM-DD" local calendar dates.
  function parseDate(s: unknown): Date | null {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(s));
    return m ? new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])) : null;
  }
  const RANK: Record<Status, number> = { open: 0, upcoming: 1, closed: 2 };
  const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  const fmt = (d: Date) => `${MONTHS[d.getMonth()]} ${d.getDate()}`;

  function toRows(list: unknown): Row[] {
    if (!Array.isArray(list)) return [];
    const t = new Date();
    const now = new Date(t.getFullYear(), t.getMonth(), t.getDate());
    const out: Row[] = [];
    for (const src of list as Season[]) {
      if (!src || typeof src.name !== "string") continue;
      let s: Season = src;
      // A split season lists its segments in `windows`; show the current one, else the next, else the last.
      const segs = (Array.isArray(s.windows) ? s.windows : [{ start: s.start, end: s.end }])
        .map((w) => ({ a: parseDate(w?.start), b: parseDate(w?.end) }))
        .filter((w): w is { a: Date; b: Date } => !!w.a && !!w.b)
        .sort((x, y) => x.a.getTime() - y.a.getTime());
      if (!segs.length) continue;
      let idx = segs.findIndex((w) => now >= w.a && now <= w.b);
      if (idx < 0) idx = segs.findIndex((w) => now < w.a);
      if (idx < 0) idx = segs.length - 1;
      const startDate = segs[idx].a;
      const endDate = segs[idx].b;
      const status: Status = now < startDate ? "upcoming" : now > endDate ? "closed" : "open";
      if (segs.length > 1) s = { ...s, note: [s.note, `${idx + 1} of ${segs.length}`].filter(Boolean).join(" · ") };
      const from = s.caveat_from ? parseDate(s.caveat_from) : null;
      const caution = status === "open" && !!s.caveat && (!from || now >= from);
      out.push({ ...s, startDate, endDate, status, caution });
    }
    return out.sort((a, b) => {
      if (RANK[a.status] !== RANK[b.status]) return RANK[a.status] - RANK[b.status];
      const key = a.status === "open" ? "endDate" : "startDate";
      return a[key].getTime() - b[key].getTime();
    });
  }

  // Which caveat panels are expanded, keyed by land + season.
  let expandedKeys = $state<Record<string, boolean>>({});
  const keyOf = (r: Row) => `${land?.id}:${r.name}`;
  function toggle(r: Row) {
    expandedKeys[keyOf(r)] = !expandedKeys[keyOf(r)];
  }

  // This land's own (zone-specific) seasons.
  let landRows = $derived(toRows(land?.seasons));

  // Statewide seasons (no zones), shown as their own section.
  let statewide = $derived(toRows(settings.seasons));

  let rules = $derived<string[]>(Array.isArray(land?.rules) ? land.rules.filter((r) => typeof r === "string") : []);
</script>

{#snippet seasonList(rows: Row[])}
  <ul class="seasons">
    {#each rows as r (r.name)}
      <li
        class="season"
        class:open={r.status === "open" && !r.caution}
        class:caution={r.caution}
        class:closed={r.status === "closed"}
      >
        <span class="sname">
          {#if r.icon}<span class="icon">{r.icon}</span>{/if}{r.name}
          {#if r.note}<span class="note">{r.note}</span>{/if}
        </span>
        <span class="range data">
          {fmt(r.startDate)} – {fmt(r.endDate)}
          {#if r.caution}
            <button
              class="warn"
              type="button"
              aria-label="Caveats for {r.name}"
              aria-expanded={!!expandedKeys[keyOf(r)]}
              onclick={() => toggle(r)}>!</button
            >
          {/if}
          <span class="dot" class:open={r.status === "open" && !r.caution} class:caution={r.caution}></span>
        </span>
        {#if r.caution && expandedKeys[keyOf(r)]}
          <p class="caveat">{r.caveat}</p>
        {/if}
      </li>
    {/each}
  </ul>
{/snippet}

<section class="panel" class:stale={expired}>
  <header>
    <p class="eyebrow">{title}</p>
    {#if lands.length}
      <select class="pick" aria-label="Game land" value={land?.id} onchange={(e) => pick(e.currentTarget.value)}>
        {#each lands as l (l.id)}<option value={l.id}>{l.name}</option>{/each}
      </select>
    {/if}
  </header>

  {#if expired}
    <p class="expired">RULES EXPIRED — season year ended; verify before relying on this</p>
  {/if}

  {#if !land}
    <p class="state-msg">No gamelands configured — add a lands list to this widget's settings.</p>
  {:else}
    <dl class="facts">
      {#if land.zone}
        <div><dt>Zone</dt><dd class="data">{land.zone}</dd></div>
      {/if}
      {#if land.days}
        <div><dt>Days</dt><dd class="data">{land.days}</dd></div>
      {/if}
      {#if land.sunday !== undefined}
        <div><dt>Sunday</dt><dd class="data" class:yes={land.sunday} class:no={!land.sunday}>{land.sunday ? "YES" : "NO"}</dd></div>
      {/if}
      {#if land.permit}
        <div><dt>Permit</dt><dd class="data">{land.permit}</dd></div>
      {/if}
    </dl>

    <div class="body">
      {#if landRows.length}
        <h3 class="sec">Seasons</h3>
        {@render seasonList(landRows)}
        {#if seasonsUrl}<a class="source sec-link" href={seasonsUrl} target="_blank" rel="noreferrer">NCWRC ↗</a>{/if}
      {/if}

      {#if statewide.length}
        <h3 class="sec">Statewide</h3>
        {@render seasonList(statewide)}
        {#if statewideUrl}<a class="source sec-link" href={statewideUrl} target="_blank" rel="noreferrer">DIGEST ↗</a>{/if}
      {/if}

      {#if rules.length}
        <h3 class="sec">Notes</h3>
        <ul class="notes">
          {#each rules as r}<li>{r}</li>{/each}
        </ul>
      {/if}
    </div>

    <footer>
      {#if land.updated}<span class="stamp">checked {land.updated}</span>{/if}
      {#if land.url}
        <a class="source" href={land.url} target="_blank" rel="noreferrer">RULE ↗</a>
      {:else if source}
        <a class="source" href={source} target="_blank" rel="noreferrer">NCWRC ↗</a>
      {/if}
    </footer>
  {/if}
</section>

<style>
  .panel {
    display: flex;
    flex-direction: column;
    min-height: 0;
  }

  header {
    display: flex;
    align-items: baseline;
    justify-content: space-between;
    gap: 8px;
    margin-bottom: 6px;
  }

  .eyebrow {
    margin: 0;
  }

  .pick {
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
    max-width: 60%;
  }
  .pick option {
    background: var(--panel-black);
    color: var(--chart-ink);
  }

  .expired {
    margin: 0 0 6px;
    padding: 2px 6px;
    border-radius: 3px;
    font-family: var(--font-display);
    font-size: 9px;
    font-weight: 600;
    letter-spacing: 0.14em;
    color: var(--panel-black);
    background: var(--ifr);
  }
  .stale .body,
  .stale .facts {
    opacity: 0.55;
  }

  .facts {
    display: flex;
    flex-wrap: wrap;
    gap: 4px 16px;
    margin: 0 0 6px;
    padding: 0 6px;
  }
  .facts div {
    display: flex;
    align-items: baseline;
    gap: 6px;
  }
  dt {
    font-family: var(--font-display);
    font-size: 9px;
    letter-spacing: 0.16em;
    text-transform: uppercase;
    color: var(--chart-ink-dim);
  }
  dd {
    margin: 0;
    font-size: 12px;
    color: var(--chart-ink);
  }
  dd.yes {
    color: var(--vfr);
  }
  dd.no {
    color: var(--ifr);
  }

  ul {
    list-style: none;
    margin: 0;
    padding: 0;
    display: flex;
    flex-direction: column;
    gap: 3px;
    overflow-y: auto;
    min-height: 0;
  }
  li {
    position: relative;
    padding: 2px 6px 2px 16px;
    font-size: 12px;
    line-height: 1.35;
    color: var(--chart-ink);
  }
  li::before {
    content: "›";
    position: absolute;
    left: 5px;
    color: var(--phosphor);
  }

  .seasons {
    margin-bottom: 2px;
  }
  li.season {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    padding: 4px 6px;
    border-radius: 4px;
  }
  li.season::before {
    content: none;
  }
  li.season.closed {
    color: var(--chart-ink-dim);
  }
  li.season {
    flex-wrap: wrap;
  }
  li.season.caution {
    background: color-mix(in srgb, var(--caution) 13%, transparent);
    box-shadow: inset 2px 0 0 var(--caution);
  }
  li.season.open {
    background: color-mix(in srgb, var(--vfr) 12%, transparent);
    box-shadow: inset 2px 0 0 var(--vfr);
  }
  .icon {
    margin-right: 6px;
  }
  .note {
    margin-left: 6px;
    font-size: 10px;
    color: var(--chart-ink-dim);
  }
  .range {
    font-size: 11px;
    color: var(--chart-ink-dim);
    white-space: nowrap;
    display: inline-flex;
    align-items: center;
    gap: 6px;
  }
  .dot {
    width: 7px;
    height: 7px;
    border-radius: 50%;
    background: var(--chart-ink-dim);
  }
  .dot.caution {
    background: var(--caution);
    box-shadow: 0 0 5px var(--caution);
  }
  .warn {
    width: 15px;
    height: 15px;
    padding: 0;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    border-radius: 50%;
    border: 1px solid var(--caution);
    background: transparent;
    color: var(--caution);
    font-family: var(--font-display);
    font-size: 10px;
    font-weight: 700;
    line-height: 1;
    cursor: pointer;
  }
  .warn:hover,
  .warn[aria-expanded="true"] {
    background: var(--caution);
    color: var(--panel-black);
  }
  .caveat {
    flex-basis: 100%;
    margin: 2px 0 2px 2px;
    padding: 4px 8px;
    font-size: 11px;
    line-height: 1.4;
    color: var(--chart-ink);
    border-left: 2px solid var(--caution);
    background: color-mix(in srgb, var(--caution) 8%, transparent);
  }
  .dot.open {
    background: var(--vfr);
    box-shadow: 0 0 5px var(--vfr);
  }
  .body {
    flex: 1;
    min-height: 0;
    overflow-y: auto;
  }
  .body ul {
    overflow: visible;
  }
  .sec {
    margin: 8px 6px 3px;
    padding-bottom: 2px;
    font-family: var(--font-display);
    font-size: 9px;
    font-weight: 600;
    letter-spacing: 0.18em;
    text-transform: uppercase;
    color: var(--phosphor);
    border-bottom: 1px solid color-mix(in srgb, var(--phosphor) 25%, transparent);
  }
  .sec-link {
    display: block;
    text-align: right;
    padding: 0 6px;
  }
  .body > .sec:first-child {
    margin-top: 2px;
  }

  footer {
    display: flex;
    justify-content: space-between;
    align-items: baseline;
    margin-top: auto;
    padding-top: 6px;
  }
  .stamp,
  .source {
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
