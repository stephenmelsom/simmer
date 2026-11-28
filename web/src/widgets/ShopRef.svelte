<script lang="ts">
  // Config-only shop reference: settings.sections[] of
  // {id, title, columns: string[], rows: string[][], notes[], url, updated}, shown as a
  // table behind a picker (simmer:shopref:selected). A fraction ↔ decimal ↔ mm converter
  // sits above it and is computed in the browser.
  import { inToMm, parseLength, toFraction } from "../lib/inches";

  interface Section {
    id: string;
    title: string;
    columns: string[];
    rows: string[][];
    notes: string[];
    url?: string;
    updated?: string;
  }

  let { settings }: { settings: Record<string, any> } = $props();

  const cell = (v: unknown) => (typeof v === "number" ? String(v) : typeof v === "string" ? v : "");
  let title = $derived<string>(typeof settings.title === "string" ? settings.title : "SHOP REFERENCE");
  let sections = $derived<Section[]>(
    Array.isArray(settings.sections)
      ? settings.sections
          .filter((s: any) => s && typeof s.id === "string")
          .map((s: any) => ({
            id: s.id,
            title: typeof s.title === "string" ? s.title : s.id,
            columns: Array.isArray(s.columns) ? s.columns.map(cell) : [],
            rows: Array.isArray(s.rows) ? s.rows.filter(Array.isArray).map((r: unknown[]) => r.map(cell)) : [],
            notes: Array.isArray(s.notes) ? s.notes.filter((n: unknown) => typeof n === "string") : [],
            url: typeof s.url === "string" ? s.url : undefined,
            updated: typeof s.updated === "string" ? s.updated : undefined,
          }))
      : [],
  );

  const KEY = "simmer:shopref:selected";
  let stored = $state<string | null>(null);
  try {
    stored = localStorage.getItem(KEY);
  } catch {}
  let current = $derived<Section | undefined>(sections.find((s) => s.id === stored) ?? sections[0]);

  function pick(id: string) {
    stored = id;
    try {
      localStorage.setItem(KEY, id);
    } catch {}
  }

  let input = $state("1 3/8");
  let inches = $derived(parseLength(input));
</script>

<section class="panel">
  <header>
    <p class="eyebrow">{title}</p>
    {#if sections.length}
      <select class="pick" aria-label="Reference" value={current?.id} onchange={(e) => pick(e.currentTarget.value)}>
        {#each sections as s (s.id)}<option value={s.id}>{s.title}</option>{/each}
      </select>
    {/if}
  </header>

  <div class="conv data">
    <input class="field" aria-label="Measurement" placeholder={'1 3/8, 1.375", 35mm'} bind:value={input} />
    {#if inches === null}
      <span class="dim">{input.trim() ? "can't read that — try 1 3/8, 1.375 or 35mm" : ""}</span>
    {:else}
      <span><span class="phosphor">{inches.toFixed(4).replace(/0+$/, "").replace(/\.$/, "")}"</span></span>
      <span><span class="phosphor">{inToMm(inches).toFixed(1)}</span> mm</span>
      <span><span class="k">1/16</span> {toFraction(inches, 16)}</span>
      <span><span class="k">1/32</span> {toFraction(inches, 32)}</span>
    {/if}
  </div>

  {#if !current}
    <p class="state-msg">No reference sections configured — add sections to this widget's settings.</p>
  {:else}
    <div class="body">
      <table class="ref">
        {#if current.columns.length}
          <thead><tr>{#each current.columns as c}<th>{c}</th>{/each}</tr></thead>
        {/if}
        <tbody>
          {#each current.rows as r}
            <tr>{#each r as v, j}<td class:first={j === 0} class:data={j > 0}>{v}</td>{/each}</tr>
          {/each}
        </tbody>
      </table>
      {#if current.notes.length}
        <ul>
          {#each current.notes as note}<li>{note}</li>{/each}
        </ul>
      {/if}
    </div>
    <footer>
      {#if current.updated}<span class="stamp">checked {current.updated}</span>{:else}<span></span>{/if}
      {#if current.url}<a class="source" href={current.url} target="_blank" rel="noreferrer">SOURCE ↗</a>{/if}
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
  .conv {
    display: flex;
    flex-wrap: wrap;
    align-items: baseline;
    gap: 4px 14px;
    padding: 0 4px 6px;
    margin-bottom: 4px;
    border-bottom: 1px solid var(--bezel-line);
    font-size: 13px;
  }
  .conv .field {
    width: 11em;
    font-size: 13px;
  }
  .k {
    font-family: var(--font-display);
    font-size: 9px;
    letter-spacing: 0.16em;
    color: var(--chart-ink-dim);
  }
  .dim {
    font-size: 11px;
    color: var(--chart-ink-dim);
  }
  .body {
    flex: 1;
    min-height: 0;
    overflow-y: auto;
  }
  .ref {
    width: 100%;
    border-collapse: collapse;
    font-size: 12px;
  }
  .ref th {
    position: sticky;
    top: 0;
    background: var(--panel-raised);
    text-align: left;
    font-weight: 400;
    font-size: 9px;
    letter-spacing: 0.16em;
    text-transform: uppercase;
    color: var(--chart-ink-dim);
    padding: 3px 6px;
    border-bottom: 1px solid var(--bezel-line);
    white-space: nowrap;
  }
  .ref td {
    padding: 3px 6px;
    border-bottom: 1px solid color-mix(in srgb, var(--bezel-line) 50%, transparent);
    color: var(--chart-ink);
  }
  .ref td.first {
    color: var(--phosphor);
    white-space: nowrap;
  }
  ul {
    list-style: none;
    margin: 6px 0 0;
    padding: 0;
  }
  li {
    position: relative;
    padding: 1px 6px 1px 16px;
    font-size: 11px;
    line-height: 1.35;
    color: var(--chart-ink-dim);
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
