<script lang="ts">
  // Area flight-category tally: every METAR station within radius_nm of a center
  // airport, bucketed with the same flightCategory() the METAR cards use.
  import { api } from "../lib/api";
  import type { Cached, FlightCategory, FlightCatsReport } from "../lib/types";

  let { settings, homeAirport }: { settings: Record<string, any>; homeAirport: string } = $props();

  let center = $derived<string>(
    (typeof settings.center === "string" && settings.center.trim() ? settings.center : homeAirport).toUpperCase(),
  );
  let radius = $derived(Number(settings.radius_nm) || 60);
  let refreshMs = $derived(Math.max(60, Number(settings.refresh_seconds) || 300) * 1000);

  let report = $state<FlightCatsReport | null>(null);
  let stale = $state(false);
  let error = $state<string | null>(null);

  const CATS: FlightCategory[] = ["VFR", "MVFR", "IFR", "LIFR"];

  async function refresh() {
    try {
      const res = await api<Cached<FlightCatsReport>>(
        `/api/widgets/flightcats?center=${encodeURIComponent(center)}&radius=${radius}`,
      );
      report = res.data;
      stale = res.stale;
      error = null;
    } catch (err) {
      if (!report) error = (err as Error).message;
      else stale = true;
    }
  }

  $effect(() => {
    refresh();
    const t = setInterval(refresh, refreshMs);
    return () => clearInterval(t);
  });

  let shown = $derived<FlightCategory[]>(report && report.counts.UNKN > 0 ? [...CATS, "UNKN"] : CATS);
  let total = $derived(report ? report.stations.length : 0);
  // Worst conditions first: those are the stations worth reading by name.
  let groups = $derived(
    report
      ? (["LIFR", "IFR", "MVFR", "VFR", "UNKN"] as FlightCategory[])
          .map((cat) => ({ cat, stations: report!.stations.filter((s) => s.category === cat) }))
          .filter((g) => g.stations.length)
      : [],
  );
</script>

<section class="panel">
  <p class="eyebrow">
    LOCAL CATEGORIES · {report?.radiusNm ?? radius} NM OF {center}
    {#if stale}<span class="stale-flag">STALE</span>{/if}
  </p>

  {#if error}
    <p class="state-msg error">No area METARs around {center} — {error}</p>
  {:else if !report}
    <p class="state-msg">Sweeping {radius} NM around {center}…</p>
  {:else if total === 0}
    <p class="state-msg">No reporting stations within {report.radiusNm} NM of {center}.</p>
  {:else}
    <div class="tiles" style:--n={shown.length}>
      {#each shown as cat (cat)}
        <div class="tile cat-{cat}" class:zero={report.counts[cat] === 0}>
          <span class="count data">{report.counts[cat]}</span>
          <span class="lbl">{cat}</span>
        </div>
      {/each}
    </div>

    <div class="list">
      {#each groups as g (g.cat)}
        <div class="row cat-{g.cat}">
          <span class="tag">{g.cat}</span>
          <span class="ids data">
            {#each g.stations as s (s.icao)}
              <span title="{s.name ?? s.icao} · {s.distanceNm} NM">{s.icao}<small>{s.distanceNm}</small></span>
            {/each}
          </span>
        </div>
      {/each}
    </div>
  {/if}
</section>

<style>
  .panel {
    display: flex;
    flex-direction: column;
    min-height: 0;
  }
  .tiles {
    display: grid;
    grid-template-columns: repeat(var(--n), minmax(0, 1fr));
    gap: 6px;
    margin-bottom: 8px;
  }
  .tile {
    display: flex;
    flex-direction: column;
    align-items: center;
    padding: 6px 2px 4px;
    border: 1px solid color-mix(in srgb, var(--cat) 55%, transparent);
    border-top: 3px solid var(--cat);
    border-radius: 3px;
    background: color-mix(in srgb, var(--cat) 10%, transparent);
  }
  .tile.zero {
    opacity: 0.4;
  }
  .count {
    font-size: 26px;
    line-height: 1.1;
    color: var(--cat);
  }
  .lbl,
  .tag {
    font-family: var(--font-display);
    font-size: 9px;
    font-weight: 600;
    letter-spacing: 0.14em;
    color: var(--cat);
  }
  .list {
    flex: 1;
    min-height: 0;
    overflow-y: auto;
    scrollbar-width: thin;
    display: flex;
    flex-direction: column;
    gap: 4px;
  }
  .row {
    display: grid;
    grid-template-columns: 40px 1fr;
    align-items: baseline;
    gap: 6px;
  }
  .ids {
    display: flex;
    flex-wrap: wrap;
    gap: 2px 8px;
    font-size: 11px;
  }
  .ids small {
    margin-left: 2px;
    font-size: 9px;
    opacity: 0.55;
  }
</style>
