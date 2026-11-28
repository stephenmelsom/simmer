<script lang="ts">
  interface Fact {
    label: string;
    value: string;
  }

  interface Species {
    id: string;
    name: string;
    icon?: string;
    facts?: Fact[]; // label/value rows: bag limit, legal methods, hours, reporting...
    notes?: string[];
    url?: string; // the rule/proclamation this entry came from
    updated?: string; // when this entry was last verified, e.g. "2026-11"
  }

  let { settings }: { settings: Record<string, any> } = $props();

  let title = $derived<string>(typeof settings.title === "string" ? settings.title : "REGULATIONS");
  let source = $derived<string | undefined>(typeof settings.source === "string" ? settings.source : undefined);
  let species = $derived<Species[]>(
    Array.isArray(settings.species)
      ? settings.species.filter((s: any) => s && typeof s.id === "string" && typeof s.name === "string")
      : [],
  );

  // Selection is per-browser (placement ids reset on every config save, so don't key by them).
  const KEY = "simmer:regs:selected";
  let stored = $state<string | null>(null);
  try {
    stored = localStorage.getItem(KEY);
  } catch {}

  let current = $derived<Species | undefined>(
    species.find((s) => s.id === stored) ?? species.find((s) => s.id === settings.default) ?? species[0],
  );

  function pick(id: string) {
    stored = id;
    try {
      localStorage.setItem(KEY, id);
    } catch {}
  }

  let facts = $derived<Fact[]>(
    Array.isArray(current?.facts)
      ? current.facts.filter((f) => f && typeof f.label === "string" && typeof f.value === "string")
      : [],
  );
  let notes = $derived<string[]>(Array.isArray(current?.notes) ? current.notes.filter((n) => typeof n === "string") : []);

  // Expired once settings.valid_through ("YYYY-MM-DD", inclusive) has passed.
  let expired = $derived.by(() => {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(settings.valid_through ?? ""));
    if (!m) return false;
    const t = new Date();
    const now = new Date(t.getFullYear(), t.getMonth(), t.getDate());
    return now > new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  });
</script>

<section class="panel" class:stale={expired}>
  <header>
    <p class="eyebrow">{title}</p>
    {#if species.length}
      <select class="pick" aria-label="Species" value={current?.id} onchange={(e) => pick(e.currentTarget.value)}>
        {#each species as s (s.id)}<option value={s.id}>{s.icon ? `${s.icon} ` : ""}{s.name}</option>{/each}
      </select>
    {/if}
  </header>

  {#if expired}
    <p class="expired">REGULATIONS EXPIRED — season year ended; verify before relying on this</p>
  {/if}

  {#if !current}
    <p class="state-msg">No species configured — add a species list to this widget's settings.</p>
  {:else}
    <div class="body">
      {#if facts.length}
        <dl class="facts">
          {#each facts as f (f.label)}
            <div class="row">
              <dt>{f.label}</dt>
              <dd>{f.value}</dd>
            </div>
          {/each}
        </dl>
      {/if}

      {#if notes.length}
        <h3 class="sec">Notes</h3>
        <ul>
          {#each notes as n}<li>{n}</li>{/each}
        </ul>
      {/if}
    </div>

    <footer>
      {#if current.updated}<span class="stamp">checked {current.updated}</span>{/if}
      {#if current.url}
        <a class="source" href={current.url} target="_blank" rel="noreferrer">RULE ↗</a>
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
  .stale .body {
    opacity: 0.55;
  }

  .body {
    flex: 1;
    min-height: 0;
    overflow-y: auto;
  }

  .facts {
    margin: 0;
    padding: 0 6px;
    display: flex;
    flex-direction: column;
    gap: 5px;
  }
  .row {
    display: grid;
    grid-template-columns: 78px minmax(0, 1fr);
    gap: 8px;
    align-items: baseline;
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
    line-height: 1.35;
    color: var(--chart-ink);
  }

  .sec {
    margin: 10px 6px 3px;
    padding-bottom: 2px;
    font-family: var(--font-display);
    font-size: 9px;
    font-weight: 600;
    letter-spacing: 0.18em;
    text-transform: uppercase;
    color: var(--phosphor);
    border-bottom: 1px solid color-mix(in srgb, var(--phosphor) 25%, transparent);
  }

  ul {
    list-style: none;
    margin: 0;
    padding: 0;
    display: flex;
    flex-direction: column;
    gap: 3px;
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
