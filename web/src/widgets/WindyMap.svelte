<script lang="ts">
  // Interactive Windy embed. Deliberate exception to "the browser only talks to
  // /api": an interactive tiled map can't be proxied, so the iframe loads
  // embed.windy.com directly. Layer choice persists in localStorage.
  import { unitsOf } from "../lib/api";

  interface Layer {
    id: string;
    label: string;
  }

  let { settings }: { settings: Record<string, any> } = $props();

  const LABELS: Record<string, string> = {
    radar: "Radar",
    satellite: "Satellite",
    clouds: "Clouds",
    lclouds: "Low clouds",
    cbase: "Cloud base",
    visibility: "Visibility",
    wind: "Wind",
    gust: "Gusts",
    rain: "Rain",
    temp: "Temp",
    dewpoint: "Dew point",
    pressure: "Pressure",
    cape: "CAPE",
    thunder: "Thunder",
  };
  const DEFAULT_LAYERS = ["radar", "satellite", "clouds", "cbase", "visibility", "wind", "gust", "rain", "temp", "pressure", "cape", "thunder"];

  let layers = $derived<Layer[]>(
    (Array.isArray(settings.layers) ? settings.layers : DEFAULT_LAYERS)
      .map((l: any) =>
        typeof l === "string"
          ? { id: l, label: LABELS[l] ?? l }
          : l && typeof l.id === "string"
            ? { id: l.id, label: typeof l.label === "string" ? l.label : (LABELS[l.id] ?? l.id) }
            : null,
      )
      .filter((l: Layer | null): l is Layer => !!l),
  );

  let lat = $derived(Number(settings.lat ?? settings.latitude) || 35.379);
  let lon = $derived(Number(settings.lon ?? settings.longitude) || -78.736);
  let zoom = $derived(Math.min(12, Math.max(3, Number(settings.zoom) || 8)));
  let product = $derived<string>(typeof settings.product === "string" ? settings.product : "ecmwf");
  let units = $derived(unitsOf(settings));
  let title = $derived<string>(typeof settings.title === "string" ? settings.title : "WEATHER MAP");

  const KEY = "simmer:windy:overlay";
  let picked = $state<string | null>(null);
  try {
    picked = localStorage.getItem(KEY);
  } catch {}

  let overlay = $derived<string>(
    layers.find((l) => l.id === picked)?.id ??
      layers.find((l) => l.id === settings.default_layer)?.id ??
      layers[0]?.id ??
      "radar",
  );

  function pick(id: string) {
    picked = id;
    try {
      localStorage.setItem(KEY, id);
    } catch {}
  }

  let src = $derived.by(() => {
    const p = new URLSearchParams({
      type: "map",
      location: "coordinates",
      lat: String(lat),
      lon: String(lon),
      detailLat: String(lat),
      detailLon: String(lon),
      zoom: String(zoom),
      overlay,
      product,
      level: "surface",
      marker: "true",
      pressure: "true",
      message: "true",
      calendar: "now",
      metricWind: "kt",
      metricTemp: units === "metric" ? "°C" : "°F",
      metricRain: units === "metric" ? "mm" : "in",
    });
    return `https://embed.windy.com/embed.html?${p}`;
  });
  let windyUrl = $derived(`https://www.windy.com/?${overlay},${lat},${lon},${zoom}`);
</script>

<section class="panel">
  <header>
    <p class="eyebrow">{title}</p>
    <a class="source" href={windyUrl} target="_blank" rel="noreferrer">OPEN IN WINDY ↗</a>
  </header>

  <div class="layers" role="toolbar" aria-label="Map layer">
    {#each layers as l (l.id)}
      <button class:active={l.id === overlay} aria-pressed={l.id === overlay} onclick={() => pick(l.id)}>{l.label}</button>
    {/each}
  </div>

  {#key src}
    <iframe class="map" {src} title="Windy weather map — {overlay}" loading="lazy" allowfullscreen></iframe>
  {/key}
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
  .layers {
    display: flex;
    flex-wrap: wrap;
    gap: 4px;
    margin-bottom: 6px;
  }
  .layers button {
    font-family: var(--font-display);
    font-size: 9px;
    font-weight: 600;
    letter-spacing: 0.14em;
    text-transform: uppercase;
    padding: 3px 7px;
    border: 1px solid color-mix(in srgb, var(--phosphor) 30%, transparent);
    border-radius: 3px;
    background: transparent;
    color: var(--chart-ink-dim);
    cursor: pointer;
  }
  .layers button:hover {
    color: var(--phosphor);
  }
  .layers button.active {
    color: var(--phosphor);
    border-color: var(--phosphor);
    background: color-mix(in srgb, var(--phosphor) 14%, transparent);
  }
  .map {
    flex: 1;
    min-height: 0;
    width: 100%;
    border: 1px solid color-mix(in srgb, var(--phosphor) 25%, transparent);
    border-radius: 3px;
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
