<script lang="ts">
  // NOAA SWPC space weather (scales, Kp forecast, alerts) plus the VHF lines
  // from the HamQSL feed the solar widget already caches.
  import { api, zulu } from "../lib/api";
  import type { Cached, SolarReport, SpaceWeather } from "../lib/types";

  let { settings = {} }: { settings?: Record<string, any> } = $props();
  let refreshMs = $derived(Math.max(300, Number(settings.refresh_seconds) || 900) * 1000);

  let sw = $state<SpaceWeather | null>(null);
  let nowMs = $state(Date.now()); // advances with each refresh, for the "now" Kp marker
  let solar = $state<SolarReport | null>(null);
  let stale = $state(false);
  let error = $state<string | null>(null);

  async function refresh() {
    nowMs = Date.now();
    const [a, b] = await Promise.allSettled([
      api<Cached<SpaceWeather>>("/api/widgets/spaceweather"),
      api<Cached<SolarReport>>("/api/widgets/solar"),
    ]);
    if (a.status === "fulfilled") {
      sw = a.value.data;
      error = null;
    } else if (!sw) error = (a.reason as Error).message;
    if (b.status === "fulfilled") solar = b.value.data;
    stale =
      (a.status === "fulfilled" ? a.value.stale : !!sw) || (b.status === "fulfilled" ? b.value.stale : !!solar);
  }

  $effect(() => {
    refresh();
    const t = setInterval(refresh, refreshMs);
    return () => clearInterval(t);
  });

  function scaleTone(n: number | null): string {
    if (n === null || n === 0) return "var(--vfr)";
    if (n <= 2) return "var(--phosphor)";
    return "var(--ifr)";
  }
  function kpTone(kp: number): string {
    if (kp < 4) return "var(--vfr)";
    if (kp < 5) return "var(--phosphor)";
    return "var(--ifr)";
  }
  function vhfTone(s: string): string {
    return /closed/i.test(s) ? "var(--chart-ink-dim)" : "var(--vfr)";
  }

  const VHF_LABEL: Record<string, string> = {
    northern_hemi: "Aurora",
    north_america: "E-skip NA",
    europe: "E-skip EU 2m",
    europe_6m: "E-skip EU 6m",
    europe_4m: "E-skip EU 4m",
  };
  // Europe paths matter little from NC; show aurora + North America by default.
  let vhfShown = $derived(
    (solar?.vhf ?? []).filter((p) =>
      Array.isArray(settings.vhf_locations) ? settings.vhf_locations.includes(p.location) : ["northern_hemi", "north_america"].includes(p.location),
    ),
  );

  const KP_MAX = 9;
  let nowIndex = $derived(sw ? sw.kp.findIndex((p) => Date.parse(p.time) + 3 * 3600_000 > nowMs) : -1);
  const day = (iso: string) => new Date(`${iso}T00:00:00Z`).toLocaleDateString(undefined, { weekday: "short", timeZone: "UTC" });
  const pct = (n: number | null) => (n === null ? "—" : `${n}%`);
</script>

<section class="panel">
  <p class="eyebrow">
    SPACE WEATHER
    {#if stale}<span class="stale-flag">STALE</span>{/if}
  </p>

  {#if error}
    <p class="state-msg error">No NOAA space weather right now — swpc.noaa.gov may be down; the panel retries on its own.</p>
  {:else if !sw}
    <p class="state-msg">Reading NOAA SWPC…</p>
  {:else}
    <div class="body">
      <div class="scales data readout">
        {#each [["R", sw.now.r, "Radio blackout"], ["S", sw.now.s, "Radiation storm"], ["G", sw.now.g, "Geomagnetic storm"]] as [k, n, title]}
          <div class="scale" title={title as string}>
            <span class="val" style:color={scaleTone(n as number | null)}>{k}{n ?? "—"}</span>
          </div>
        {/each}
      </div>

      <h3 class="sec">Kp · 24 h + forecast</h3>
      <div class="kp" role="img" aria-label="Planetary K index, last 24 hours and 3-day forecast">
        {#each sw.kp as p, i (p.time)}
          <span
            class="bar"
            class:pred={p.kind === "predicted"}
            class:now={i === nowIndex}
            style:height={`${Math.max(4, (p.kp / KP_MAX) * 100)}%`}
            style:background={kpTone(p.kp)}
            title={`${zulu(p.time)} ${new Date(p.time).toLocaleDateString(undefined, { weekday: "short", timeZone: "UTC" })} · Kp ${p.kp.toFixed(1)} (${p.kind})`}
          ></span>
        {/each}
      </div>

      {#if sw.outlook.length}
        <table class="tbl data">
          <thead><tr><th></th><th>R1+</th><th>R3+</th><th>S1+</th><th>G</th></tr></thead>
          <tbody>
            {#each sw.outlook as o (o.date)}
              <tr>
                <td class="lbl">{day(o.date)}</td>
                <td>{pct(o.rMinorProb)}</td>
                <td>{pct(o.rMajorProb)}</td>
                <td>{pct(o.sProb)}</td>
                <td style:color={scaleTone(o.g)}>G{o.g ?? "—"}</td>
              </tr>
            {/each}
          </tbody>
        </table>
      {/if}

      {#if vhfShown.length || solar?.muf != null}
        <h3 class="sec">VHF</h3>
        <dl class="vhf">
          {#each vhfShown as p (p.name + p.location)}
            <div><dt>{VHF_LABEL[p.location] ?? `${p.name} ${p.location}`}</dt><dd style:color={vhfTone(p.status)}>{p.status}</dd></div>
          {/each}
          {#if solar?.muf != null}<div><dt>MUF</dt><dd class="data">{solar.muf} MHz</dd></div>{/if}
        </dl>
      {/if}

      {#if sw.alerts.length}
        <h3 class="sec">Alerts · 48 h</h3>
        <ul class="alerts">
          {#each sw.alerts as a (a.id + a.issued)}
            <li><span class="data when">{zulu(a.issued)}</span> {a.headline.replace(/^[A-Z ]+:\s*/, "")}</li>
          {/each}
        </ul>
      {/if}
    </div>
  {/if}
</section>

<style>
  .body {
    flex: 1;
    min-height: 0;
    overflow-y: auto;
  }
  .scales {
    display: flex;
    justify-content: space-around;
    padding: 4px 4px 8px;
  }
  .val {
    font-size: 24px;
    font-weight: 500;
  }

  .sec {
    margin: 8px 0 4px;
    padding-bottom: 2px;
    font-family: var(--font-display);
    font-size: 9px;
    font-weight: 600;
    letter-spacing: 0.18em;
    text-transform: uppercase;
    color: var(--phosphor);
    border-bottom: 1px solid color-mix(in srgb, var(--phosphor) 25%, transparent);
  }

  .kp {
    display: flex;
    align-items: flex-end;
    gap: 1px;
    height: 44px;
  }
  .bar {
    flex: 1;
    min-width: 2px;
    border-radius: 1px 1px 0 0;
  }
  .bar.pred {
    opacity: 0.45;
  }
  .bar.now {
    outline: 1px solid var(--chart-ink);
    outline-offset: 1px;
  }

  .tbl {
    width: 100%;
    border-collapse: collapse;
    font-size: 11px;
    margin-top: 6px;
  }
  .tbl th {
    text-align: left;
    font-weight: 400;
    font-size: 9px;
    letter-spacing: 0.16em;
    color: var(--chart-ink-dim);
    padding: 2px 4px;
    border-bottom: 1px solid var(--bezel-line);
  }
  .tbl td {
    padding: 2px 4px;
    color: var(--chart-ink);
  }
  .lbl {
    color: var(--chart-ink-dim) !important;
  }

  .vhf {
    margin: 0;
    display: flex;
    flex-direction: column;
    gap: 2px;
  }
  .vhf div {
    display: flex;
    justify-content: space-between;
    font-size: 12px;
  }
  .vhf dt {
    color: var(--chart-ink-dim);
  }
  .vhf dd {
    margin: 0;
  }

  .alerts {
    list-style: none;
    margin: 0;
    padding: 0;
    display: flex;
    flex-direction: column;
    gap: 3px;
    font-size: 11px;
    line-height: 1.35;
    color: var(--chart-ink);
  }
  .when {
    color: var(--chart-ink-dim);
  }
</style>
