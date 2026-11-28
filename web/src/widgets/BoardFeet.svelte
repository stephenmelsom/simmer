<script lang="ts">
  // Browser-only board-feet cut list. Rows live in localStorage (simmer:boardfeet:rows),
  // so they survive reloads and config saves. BF = T × W × L (inches) / 144 × qty, with
  // thickness in quarters (rough lumber is sold by nominal quarters: 4/4 = 1").
  interface Price {
    name: string;
    price: number;
  }
  interface Row {
    qty: number;
    quarters: number;
    width: number; // inches
    length: number; // inches or feet, per `unit`
    species: string;
  }

  let { settings }: { settings: Record<string, any> } = $props();

  const QUARTERS = [4, 5, 6, 8, 10, 12, 16];
  const ROWS_KEY = "simmer:boardfeet:rows";
  const UNIT_KEY = "simmer:boardfeet:unit";

  let title = $derived<string>(typeof settings.title === "string" ? settings.title : "BOARD FEET");
  let waste = $derived<number>(
    typeof settings.waste_percent === "number" && settings.waste_percent >= 0 ? settings.waste_percent : 15,
  );
  let basePrice = $derived<number | undefined>(
    typeof settings.price_per_bf === "number" && settings.price_per_bf > 0 ? settings.price_per_bf : undefined,
  );
  let prices = $derived<Price[]>(
    Array.isArray(settings.prices)
      ? settings.prices.filter((p: any) => p && typeof p.name === "string" && typeof p.price === "number")
      : [],
  );

  const blank = (): Row => ({ qty: 1, quarters: 4, width: 6, length: 96, species: "" });

  function load<T>(key: string, fallback: T): T {
    try {
      const raw = localStorage.getItem(key);
      if (raw) return JSON.parse(raw) as T;
    } catch {}
    return fallback;
  }

  let unit = $state<"in" | "ft">(load<string>(UNIT_KEY, "in") === "ft" ? "ft" : "in");
  let rows = $state<Row[]>(
    (() => {
      const r = load<unknown>(ROWS_KEY, null);
      return Array.isArray(r) && r.length ? (r as Row[]).map((x) => ({ ...blank(), ...x })) : [blank()];
    })(),
  );

  $effect(() => {
    try {
      localStorage.setItem(ROWS_KEY, JSON.stringify(rows));
      localStorage.setItem(UNIT_KEY, JSON.stringify(unit));
    } catch {}
  });

  const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) && v > 0 ? v : 0);
  const lengthIn = (r: Row) => num(r.length) * (unit === "ft" ? 12 : 1);
  const bf = (r: Row) => (num(r.qty) * (num(r.quarters) / 4) * num(r.width) * lengthIn(r)) / 144;
  const priceOf = (r: Row) => prices.find((p) => p.name === r.species)?.price ?? basePrice;

  let totalBf = $derived(rows.reduce((sum, r) => sum + bf(r), 0));
  let withWaste = $derived(totalBf * (1 + waste / 100));
  // Cost only when every row with board feet has a price; otherwise it would quietly undercount.
  let cost = $derived.by(() => {
    let sum = 0;
    for (const r of rows) {
      if (!bf(r)) continue;
      const p = priceOf(r);
      if (p === undefined) return undefined;
      sum += bf(r) * (1 + waste / 100) * p;
    }
    return sum;
  });

  function setUnit(u: "in" | "ft") {
    if (u === unit) return;
    // Convert the entered lengths so the board doesn't silently change size.
    const k = u === "ft" ? 1 / 12 : 12;
    rows = rows.map((r) => ({ ...r, length: Math.round(num(r.length) * k * 100) / 100 }));
    unit = u;
  }

  const add = () => (rows = [...rows, { ...(rows.at(-1) ?? blank()) }]);
  const remove = (i: number) => (rows = rows.length > 1 ? rows.filter((_, j) => j !== i) : [blank()]);
  const clear = () => (rows = [blank()]);
  const fmt = (n: number) => n.toFixed(2);
</script>

<section class="panel">
  <header>
    <p class="eyebrow">{title}</p>
    <div class="unit" role="group" aria-label="Length unit">
      <button class="btn" class:on={unit === "in"} onclick={() => setUnit("in")}>IN</button>
      <button class="btn" class:on={unit === "ft"} onclick={() => setUnit("ft")}>FT</button>
    </div>
  </header>

  <div class="body">
    <table class="cut data">
      <thead>
        <tr>
          <th>QTY</th>
          <th>THICK</th>
          <th>WIDTH IN</th>
          <th>LEN {unit.toUpperCase()}</th>
          {#if prices.length}<th>SPECIES</th>{/if}
          <th class="r">BF</th>
          <th></th>
        </tr>
      </thead>
      <tbody>
        {#each rows as r, i}
          <tr>
            <td><input class="field n" type="number" min="1" step="1" aria-label="Quantity" bind:value={r.qty} /></td>
            <td>
              <select class="field" aria-label="Thickness" bind:value={r.quarters}>
                {#each QUARTERS as q}<option value={q}>{q}/4</option>{/each}
              </select>
            </td>
            <td><input class="field n" type="number" min="0" step="0.25" aria-label="Width (in)" bind:value={r.width} /></td>
            <td>
              <input class="field n" type="number" min="0" step={unit === "ft" ? 0.5 : 1} aria-label={`Length (${unit})`} bind:value={r.length} />
            </td>
            {#if prices.length}
              <td>
                <select class="field sp" aria-label="Species" bind:value={r.species}>
                  <option value="">{basePrice !== undefined ? "default" : "—"}</option>
                  {#each prices as p (p.name)}<option value={p.name}>{p.name}</option>{/each}
                </select>
              </td>
            {/if}
            <td class="r phosphor">{fmt(bf(r))}</td>
            <td><button class="btn ghost" aria-label="Remove row" onclick={() => remove(i)}>✕</button></td>
          </tr>
        {/each}
      </tbody>
    </table>
    <div class="actions">
      <button class="btn" onclick={add}>+ ROW</button>
      <button class="btn ghost" onclick={clear}>CLEAR</button>
    </div>
  </div>

  <footer class="data">
    <div><span class="k">TOTAL</span> <span class="v">{fmt(totalBf)} BF</span></div>
    <div><span class="k">+{waste}% WASTE</span> <span class="v phosphor">{fmt(withWaste)} BF</span></div>
    {#if cost !== undefined && (basePrice !== undefined || prices.length)}
      <div><span class="k">COST</span> <span class="v phosphor">${cost.toFixed(2)}</span></div>
    {/if}
  </footer>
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
  .unit {
    display: flex;
    gap: 3px;
  }
  .body {
    flex: 1;
    min-height: 0;
    overflow-y: auto;
  }
  .cut {
    width: 100%;
    border-collapse: collapse;
    font-size: 12px;
  }
  .cut th {
    position: sticky;
    top: 0;
    z-index: 1;
    background: var(--panel-raised);
    text-align: left;
    font-weight: 400;
    font-size: 9px;
    letter-spacing: 0.16em;
    color: var(--chart-ink-dim);
    padding: 3px 4px;
    border-bottom: 1px solid var(--bezel-line);
    white-space: nowrap;
  }
  .cut td {
    padding: 2px 4px;
    border-bottom: 1px solid color-mix(in srgb, var(--bezel-line) 50%, transparent);
  }
  .r {
    text-align: right;
  }
  .field.n {
    width: 5.5em;
  }
  .field.sp {
    max-width: 9em;
  }
  .actions {
    display: flex;
    gap: 6px;
    padding: 6px 4px 0;
  }
  footer {
    display: flex;
    flex-wrap: wrap;
    gap: 4px 18px;
    margin-top: 6px;
    padding-top: 6px;
    border-top: 1px solid var(--bezel-line);
  }
  .k {
    font-family: var(--font-display);
    font-size: 9px;
    letter-spacing: 0.16em;
    color: var(--chart-ink-dim);
  }
  .v {
    font-size: 14px;
  }
</style>
