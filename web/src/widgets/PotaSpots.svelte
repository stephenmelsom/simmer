<script lang="ts">
  // Live Parks on the Air activator spots (api.pota.app, proxied + cached 60 s).
  import { api, ageOf, zulu } from "../lib/api";
  import type { Cached, PotaSpot } from "../lib/types";

  let { settings = {} }: { settings?: Record<string, any> } = $props();
  let refreshMs = $derived(Math.max(60, Number(settings.refresh_seconds) || 90) * 1000);
  const list = (v: unknown) => (Array.isArray(v) ? v.map(String).join(",") : typeof v === "string" ? v : "");
  let query = $derived.by(() => {
    const q = new URLSearchParams();
    if (list(settings.bands)) q.set("bands", list(settings.bands));
    if (list(settings.modes)) q.set("modes", list(settings.modes));
    q.set("max", String(Number(settings.max) || 25));
    return q.toString();
  });
  let filterLabel = $derived([list(settings.bands), list(settings.modes)].filter(Boolean).join(" · ").replace(/,/g, " "));

  let spots = $state<PotaSpot[] | null>(null);
  let stale = $state(false);
  let error = $state<string | null>(null);
  let fetchedAt = $state<string | null>(null);

  async function refresh() {
    try {
      const res = await api<Cached<PotaSpot[]>>(`/api/widgets/pota?${query}`);
      spots = res.data;
      stale = res.stale;
      fetchedAt = new Date(res.fetchedAt).toISOString();
      error = null;
    } catch (err) {
      if (!spots) error = (err as Error).message;
      else stale = true;
    }
  }

  $effect(() => {
    void query;
    refresh();
    const t = setInterval(refresh, refreshMs);
    return () => clearInterval(t);
  });

  const mhz = (khz: number | null) => (khz === null ? "—" : (khz / 1000).toFixed(3));
</script>

<section class="panel">
  <p class="eyebrow">
    POTA SPOTS{filterLabel ? ` · ${filterLabel.toUpperCase()}` : ""}
    {#if stale}<span class="stale-flag">STALE</span>{:else if fetchedAt}<span class="age">{ageOf(fetchedAt)}</span>{/if}
  </p>

  {#if error}
    <p class="state-msg error">No POTA spots — {error}</p>
  {:else if !spots}
    <p class="state-msg">Reading pota.app…</p>
  {:else if spots.length === 0}
    <p class="state-msg">No activators spotted{filterLabel ? " on these bands/modes" : ""} right now.</p>
  {:else}
    <div class="body">
      <table class="spots data">
        <thead><tr><th>Z</th><th>CALL</th><th>MHZ</th><th>MODE</th><th>PARK</th></tr></thead>
        <tbody>
          {#each spots as s (s.id)}
            <tr title={s.comment ?? ""}>
              <td class="dim">{zulu(s.time).replace("Z", "")}</td>
              <td class="call phosphor">{s.activator}</td>
              <td>{mhz(s.frequencyKhz)}</td>
              <td>{s.mode}</td>
              <td class="park">
                <a href={`https://pota.app/#/park/${encodeURIComponent(s.park)}`} target="_blank" rel="noreferrer">{s.park}</a>
                <span class="pname">{s.parkName ?? ""}{s.location ? ` · ${s.location}` : ""}</span>
              </td>
            </tr>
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
  .spots {
    width: 100%;
    border-collapse: collapse;
    font-size: 12px;
  }
  .spots th {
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
  .spots td {
    padding: 3px 5px;
    border-bottom: 1px solid color-mix(in srgb, var(--bezel-line) 50%, transparent);
    color: var(--chart-ink);
    white-space: nowrap;
  }
  .dim {
    color: var(--chart-ink-dim) !important;
  }
  .park {
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
    max-width: 0;
    width: 100%;
  }
  .pname {
    margin-left: 6px;
    font-family: var(--font-body);
    font-size: 11px;
    color: var(--chart-ink-dim);
  }
</style>
