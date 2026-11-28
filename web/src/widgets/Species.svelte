<script lang="ts">
  // Config-only species reference + wood movement calculator. settings.species[] of
  // {id, name, janka (lbf), sg (specific gravity @12% MC), cr, ct (Wood Handbook
  // dimensional-change coefficients per 1% MC), notes[], cautions[], url}.
  // Movement: ΔW = W × C × ΔMC (Wood Handbook eq. 13-3), valid for 6–14% MC.
  import { untrack } from "svelte";
  import { toFraction } from "../lib/inches";

  interface Species {
    id: string;
    name: string;
    janka?: number;
    sg?: number;
    cr?: number;
    ct?: number;
    notes?: string[];
    cautions?: string[];
    url?: string;
  }

  let { settings }: { settings: Record<string, any> } = $props();

  let title = $derived<string>(typeof settings.title === "string" ? settings.title : "SPECIES");
  let source = $derived<string | undefined>(typeof settings.source === "string" ? settings.source : undefined);
  let species = $derived<Species[]>(
    Array.isArray(settings.species)
      ? settings.species.filter((s: any) => s && typeof s.id === "string" && typeof s.name === "string")
      : [],
  );

  const KEY = "simmer:species:selected";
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

  const n = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : undefined);
  const strs = (v: unknown) => (Array.isArray(v) ? v.filter((x) => typeof x === "string") : []);

  // SG is on oven-dry weight; weight at 12% MC adds the water back.
  let lbPerFt3 = $derived(n(current?.sg) !== undefined ? current!.sg! * 62.4 * 1.12 : undefined);
  let ratio = $derived(n(current?.ct) && n(current?.cr) ? current!.ct! / current!.cr! : undefined);

  // Calculator inputs — per session, seeded once from settings (a config save remounts
  // the widget, so there's nothing to keep in sync).
  const initial = (key: string, fallback: number) =>
    untrack(() => (typeof settings[key] === "number" ? (settings[key] as number) : fallback));
  let width = $state<number>(12);
  let mcFrom = $state<number>(initial("mc_from", 6));
  let mcTo = $state<number>(initial("mc_to", 12));
  let grain = $state<"flat" | "quarter">("flat");

  let coeff = $derived(grain === "flat" ? n(current?.ct) : n(current?.cr));
  let delta = $derived(
    coeff !== undefined && Number.isFinite(width) && Number.isFinite(mcFrom) && Number.isFinite(mcTo)
      ? width * coeff * (mcTo - mcFrom)
      : undefined,
  );
  let outOfRange = $derived([mcFrom, mcTo].some((m) => m < 6 || m > 14));
</script>

<section class="panel">
  <header>
    <p class="eyebrow">{title}</p>
    {#if species.length}
      <select class="pick" aria-label="Species" value={current?.id} onchange={(e) => pick(e.currentTarget.value)}>
        {#each species as s (s.id)}<option value={s.id}>{s.name}</option>{/each}
      </select>
    {/if}
  </header>

  {#if !current}
    <p class="state-msg">No species configured — add a species list to this widget's settings.</p>
  {:else}
    <div class="body">
      <dl class="facts data">
        {#if n(current.janka) !== undefined}
          <div><dt>JANKA</dt><dd class="phosphor">{current.janka!.toLocaleString()} lbf</dd></div>
        {/if}
        {#if lbPerFt3 !== undefined}
          <div><dt>WEIGHT</dt><dd>{lbPerFt3.toFixed(0)} lb/ft³ · {(lbPerFt3 / 12).toFixed(1)} lb/BF</dd></div>
        {/if}
        {#if ratio !== undefined}
          <div><dt>T/R</dt><dd>{ratio.toFixed(1)}</dd></div>
        {/if}
      </dl>

      {#if coeff !== undefined}
        <div class="calc">
          <h3 class="sec">Movement</h3>
          <div class="inputs">
            <label>W <input class="field" type="number" min="0" step="0.25" bind:value={width} /> in</label>
            <label>MC <input class="field mc" type="number" min="0" max="30" bind:value={mcFrom} /> →
              <input class="field mc" type="number" min="0" max="30" bind:value={mcTo} /> %</label>
            <span class="grain" role="group" aria-label="Grain">
              <button class="btn" class:on={grain === "flat"} onclick={() => (grain = "flat")}>FLAT</button>
              <button class="btn" class:on={grain === "quarter"} onclick={() => (grain = "quarter")}>QTR</button>
            </span>
          </div>
          {#if delta !== undefined}
            <p class="result data">
              <span class="phosphor big">{delta >= 0 ? "+" : ""}{delta.toFixed(3)}"</span>
              <span class="dim">≈ {delta >= 0 ? "+" : ""}{toFraction(delta, 32)} · {delta >= 0 ? "swells" : "shrinks"} across the width</span>
            </p>
          {/if}
          {#if outOfRange}<p class="warn">Coefficients are for 6–14% MC; outside that range this is an estimate.</p>{/if}
        </div>
      {/if}

      {#if strs(current.cautions).length}
        <ul class="cautions">
          {#each strs(current.cautions) as c}<li>{c}</li>{/each}
        </ul>
      {/if}
      {#if strs(current.notes).length}
        <ul>
          {#each strs(current.notes) as note}<li>{note}</li>{/each}
        </ul>
      {/if}
    </div>

    <footer>
      {#if current.url}
        <a class="source" href={current.url} target="_blank" rel="noreferrer">MORE ↗</a>
      {:else if source}
        <a class="source" href={source} target="_blank" rel="noreferrer">WOOD HANDBOOK ↗</a>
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
  .body {
    flex: 1;
    min-height: 0;
    overflow-y: auto;
  }
  .facts {
    margin: 0;
    padding: 0 6px;
    display: flex;
    flex-wrap: wrap;
    gap: 4px 16px;
  }
  .facts div {
    display: flex;
    gap: 6px;
    align-items: baseline;
  }
  dt,
  .inputs label {
    font-family: var(--font-display);
    font-size: 9px;
    letter-spacing: 0.16em;
    color: var(--chart-ink-dim);
  }
  dd {
    margin: 0;
    font-size: 13px;
  }
  .sec {
    margin: 10px 6px 4px;
    padding-bottom: 2px;
    font-family: var(--font-display);
    font-size: 9px;
    font-weight: 600;
    letter-spacing: 0.18em;
    text-transform: uppercase;
    color: var(--phosphor);
    border-bottom: 1px solid color-mix(in srgb, var(--phosphor) 25%, transparent);
  }
  .inputs {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 6px 12px;
    padding: 0 6px;
  }
  .inputs .field {
    width: 4.5em;
  }
  .inputs .field.mc {
    width: 3.5em;
  }
  .grain {
    display: flex;
    gap: 3px;
  }
  .result {
    margin: 6px 6px 0;
    display: flex;
    flex-wrap: wrap;
    align-items: baseline;
    gap: 4px 10px;
  }
  .big {
    font-size: 18px;
  }
  .dim {
    font-size: 11px;
    color: var(--chart-ink-dim);
  }
  .warn {
    margin: 4px 6px 0;
    font-size: 11px;
    color: var(--caution);
  }
  ul {
    list-style: none;
    margin: 8px 0 0;
    padding: 0;
    display: flex;
    flex-direction: column;
    gap: 3px;
  }
  li {
    position: relative;
    padding: 1px 6px 1px 16px;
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
  .cautions li {
    color: var(--caution);
  }
  .cautions li::before {
    content: "!";
    color: var(--caution);
  }
  footer {
    display: flex;
    justify-content: flex-end;
    margin-top: auto;
    padding-top: 6px;
  }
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
