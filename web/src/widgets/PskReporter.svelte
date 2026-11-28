<script lang="ts">
  // "Who hears me": PSK Reporter reception reports for the configured callsign.
  // The server polls PSK Reporter at most every 5 minutes, so faster refresh is pointless.
  import { api, ageOf } from "../lib/api";
  import type { Cached, PskReport } from "../lib/types";

  let { settings, placementId }: { settings: Record<string, any>; placementId: number } = $props();
  let refreshMs = $derived(Math.max(300, Number(settings.refresh_seconds) || 300) * 1000);
  let callsign = $derived(String(settings.callsign ?? "").trim().toUpperCase());

  let report = $state<PskReport | null>(null);
  let stale = $state(false);
  let error = $state<string | null>(null);
  let fetchedAt = $state<string | null>(null);

  async function refresh() {
    try {
      const res = await api<Cached<PskReport>>(`/api/widgets/pskreporter?placement=${placementId}`);
      report = res.data;
      stale = res.stale;
      fetchedAt = new Date(res.fetchedAt).toISOString();
      error = null;
    } catch (err) {
      if (!report) error = (err as Error).message;
      else stale = true;
    }
  }

  $effect(() => {
    if (!callsign) return;
    refresh();
    const t = setInterval(refresh, refreshMs);
    return () => clearInterval(t);
  });

  const span = (m: number) => (m >= 60 ? `${Math.round(m / 60)} H` : `${m} MIN`);
</script>

<section class="panel">
  <p class="eyebrow">
    HEARD{callsign ? ` · ${callsign}` : ""}{report ? ` · ${span(report.windowMinutes)}` : ""}
    {#if stale}<span class="stale-flag">STALE</span>{:else if fetchedAt}<span class="age">{ageOf(fetchedAt)}</span>{/if}
  </p>

  {#if !callsign}
    <p class="state-msg">Set a callsign in this widget's settings to see who's hearing you.</p>
  {:else if error}
    <p class="state-msg error">No PSK Reporter data — {error}</p>
  {:else if !report}
    <p class="state-msg">Asking PSK Reporter…</p>
  {:else if report.count === 0}
    <p class="state-msg">Nobody has reported {callsign} in the last {span(report.windowMinutes).toLowerCase()}. Get on the air!</p>
  {:else}
    <div class="body">
      <div class="totals data readout">
        <div><span class="val phosphor">{report.count}</span><span class="lbl">REPORTS</span></div>
        <div><span class="val phosphor">{report.receivers}</span><span class="lbl">STATIONS</span></div>
      </div>

      <div class="bands data">
        {#each report.bands as b (b.band)}
          <span class="chip" title={b.maxKm !== null ? `farthest ${b.maxKm} km` : ""}>{b.band} <b>{b.count}</b></span>
        {/each}
      </div>

      <table class="far data">
        <tbody>
          {#each report.farthest as s (s.receiver)}
            <tr title={s.locator ?? ""}>
              <td class="call">{s.receiver}</td>
              <td class="km">{s.distanceKm !== null ? `${s.distanceKm.toLocaleString()} km` : "—"}</td>
              <td class="dim">{s.band}</td>
              <td class="dim">{s.snr !== null ? `${s.snr > 0 ? "+" : ""}${s.snr}` : ""}</td>
            </tr>
            {#if s.where}<tr class="where"><td colspan="4">{s.where}</td></tr>{/if}
          {/each}
        </tbody>
      </table>
    </div>
  {/if}
</section>

<style>
  .body {
    flex: 1;
    min-height: 0;
    overflow-y: auto;
  }
  .totals {
    display: flex;
    justify-content: space-around;
    padding: 2px 0 8px;
  }
  .totals div {
    display: flex;
    flex-direction: column;
    align-items: center;
  }
  .val {
    font-size: 22px;
  }
  .lbl {
    font-size: 9px;
    letter-spacing: 0.18em;
    color: var(--chart-ink-dim);
  }
  .bands {
    display: flex;
    flex-wrap: wrap;
    gap: 4px;
    margin-bottom: 6px;
  }
  .chip {
    font-size: 10px;
    padding: 1px 5px;
    border-radius: 3px;
    border: 1px solid var(--bezel-line);
    color: var(--chart-ink-dim);
  }
  .chip b {
    color: var(--chart-ink);
    font-weight: 500;
  }
  .far {
    width: 100%;
    border-collapse: collapse;
    font-size: 12px;
  }
  .far td {
    padding: 2px 3px 0;
    color: var(--chart-ink);
    white-space: nowrap;
  }
  .km {
    text-align: right;
  }
  .dim {
    color: var(--chart-ink-dim) !important;
    text-align: right;
  }
  .where td {
    padding: 0 3px 3px;
    font-family: var(--font-body);
    font-size: 10px;
    color: var(--chart-ink-dim);
    border-bottom: 1px solid color-mix(in srgb, var(--bezel-line) 50%, transparent);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
    max-width: 0;
  }
</style>
