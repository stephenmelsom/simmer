<script lang="ts">
  interface Land {
    id: string;
    name: string;
    region?: string;
    zone?: string; // NCWRC deer zone(s), by county
    bear?: string; // bear unit + season window(s), by county
    url?: string; // that land's rule/map page
    days?: string; // e.g. "7 days/week"
    sunday?: boolean;
    permit?: string;
    rules?: string[];
    updated?: string; // when this entry was last verified, e.g. "2026-11"
  }

  let { settings }: { settings: Record<string, any> } = $props();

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

  let rules = $derived<string[]>(Array.isArray(land?.rules) ? land.rules.filter((r) => typeof r === "string") : []);
</script>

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
      {#if land.bear}
        <div><dt>Bear</dt><dd class="data">{land.bear}</dd></div>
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

    {#if rules.length}
      <ul>
        {#each rules as r}<li>{r}</li>{/each}
      </ul>
    {/if}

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
  .stale ul,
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
