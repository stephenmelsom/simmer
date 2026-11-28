<script lang="ts">
  // Config-only local repeater list: settings.repeaters[] of
  // {name, freq, offset, tone, mode, location, notes, url}, plus settings.updated.
  interface Repeater {
    name?: string;
    freq: string;
    offset?: string;
    tone?: string;
    mode?: string;
    location?: string;
    notes?: string;
    url?: string;
  }

  let { settings }: { settings: Record<string, any> } = $props();

  let title = $derived<string>(typeof settings.title === "string" ? settings.title : "REPEATERS");
  const s = (v: unknown) => (typeof v === "number" ? String(v) : typeof v === "string" ? v : undefined);
  let rows = $derived<Repeater[]>(
    Array.isArray(settings.repeaters)
      ? settings.repeaters
          .filter((r: any) => r && s(r.freq))
          .map((r: any) => ({
            name: s(r.name),
            freq: s(r.freq)!,
            offset: s(r.offset),
            tone: s(r.tone),
            mode: s(r.mode),
            location: s(r.location),
            notes: s(r.notes),
            url: s(r.url),
          }))
      : [],
  );
</script>

<section class="panel">
  <p class="eyebrow">{title}</p>

  {#if rows.length === 0}
    <p class="state-msg">No repeaters configured. Add a repeaters list to this widget's settings.</p>
  {:else}
    <div class="body">
      <table class="rpt data">
        <thead><tr><th>FREQ</th><th>OFFS</th><th>TONE</th><th>NAME</th></tr></thead>
        <tbody>
          {#each rows as r, i (r.freq + i)}
            <tr title={r.notes ?? ""}>
              <td class="phosphor">{r.freq}</td>
              <td>{r.offset ?? ""}</td>
              <td>{r.tone ?? ""}</td>
              <td class="name">
                {#if r.url}<a href={r.url} target="_blank" rel="noreferrer">{r.name ?? "—"}</a>{:else}{r.name ?? ""}{/if}
                {#if r.mode || r.location}<span class="meta">{[r.mode, r.location].filter(Boolean).join(" · ")}</span>{/if}
              </td>
            </tr>
          {/each}
        </tbody>
      </table>
    </div>
    {#if typeof settings.updated === "string" && settings.updated}<p class="stamp">checked {settings.updated}</p>{/if}
  {/if}
</section>

<style>
  .body {
    flex: 1;
    min-height: 0;
    overflow-y: auto;
  }
  .rpt {
    width: 100%;
    border-collapse: collapse;
    font-size: 12px;
  }
  .rpt th {
    position: sticky;
    top: 0;
    background: var(--panel-raised);
    text-align: left;
    font-weight: 400;
    font-size: 9px;
    letter-spacing: 0.16em;
    color: var(--chart-ink-dim);
    padding: 3px 5px;
    border-bottom: 1px solid var(--bezel-line);
  }
  .rpt td {
    padding: 3px 5px;
    border-bottom: 1px solid color-mix(in srgb, var(--bezel-line) 50%, transparent);
    color: var(--chart-ink);
    white-space: nowrap;
  }
  .name {
    font-family: var(--font-body);
    overflow: hidden;
    text-overflow: ellipsis;
    max-width: 0;
    width: 100%;
  }
  .meta {
    margin-left: 6px;
    font-size: 10px;
    color: var(--chart-ink-dim);
  }
  .stamp {
    margin: 6px 0 0;
    font-family: var(--font-display);
    font-size: 9px;
    letter-spacing: 0.16em;
    text-transform: uppercase;
    color: var(--chart-ink-dim);
  }
</style>
