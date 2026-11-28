<script lang="ts">
  // Official NCWRC PDF map for the land picked in the Gamelands widget. The PDF is
  // proxied + cached by the server (/api/widgets/maps/pdf); URLs live in settings.maps.
  interface MapItem {
    id: string;
    name: string;
    url?: string;
  }

  let { settings, placementId }: { settings: Record<string, any>; placementId: number } = $props();

  let title = $derived<string>(typeof settings.title === "string" ? settings.title : "GAMELAND MAP");
  let source = $derived<string | undefined>(typeof settings.source === "string" ? settings.source : undefined);
  let maps = $derived<MapItem[]>(
    Array.isArray(settings.maps)
      ? settings.maps.filter((m: any) => m && typeof m.id === "string" && typeof m.name === "string")
      : [],
  );

  // Shares the Gamelands widget's selection (same key; see Gamelands.svelte).
  const KEY = "simmer:gamelands:selected";
  let selected = $state<string | null>(null);
  try {
    selected = localStorage.getItem(KEY);
  } catch {}

  $effect(() => {
    const onPick = (e: Event) => (selected = (e as CustomEvent<string>).detail);
    const onStorage = (e: StorageEvent) => {
      if (e.key === KEY) selected = e.newValue;
    };
    window.addEventListener("simmer:gamelands:select", onPick);
    window.addEventListener("storage", onStorage);
    return () => {
      window.removeEventListener("simmer:gamelands:select", onPick);
      window.removeEventListener("storage", onStorage);
    };
  });

  let map = $derived<MapItem | undefined>(
    maps.find((m) => m.id === selected) ?? maps.find((m) => m.id === settings.default) ?? maps[0],
  );
  let pdf = $derived(
    map ? `/api/widgets/maps/pdf?placement=${placementId}&land=${encodeURIComponent(map.id)}` : undefined,
  );
</script>

<section class="panel">
  <header>
    <p class="eyebrow">{title}</p>
    {#if map}<span class="name">{map.name}</span>{/if}
  </header>

  {#if map && pdf}
    {#key pdf}
      <iframe class="pdf" src="{pdf}#view=Fit" title="{map.name} game land map"></iframe>
    {/key}
    <footer>
      <a class="source" href={pdf} target="_blank" rel="noreferrer">OPEN PDF ↗</a>
      {#if map.url}<a class="source" href={map.url} target="_blank" rel="noreferrer">NCWRC ↗</a>
      {:else if source}<a class="source" href={source} target="_blank" rel="noreferrer">NCWRC ↗</a>{/if}
    </footer>
  {:else}
    <p class="state-msg">No maps configured.</p>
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
  .name {
    font-family: var(--font-display);
    font-size: 9px;
    font-weight: 600;
    letter-spacing: 0.14em;
    text-transform: uppercase;
    color: var(--phosphor);
  }
  .pdf {
    flex: 1;
    min-height: 0;
    width: 100%;
    border: 1px solid color-mix(in srgb, var(--phosphor) 25%, transparent);
    border-radius: 3px;
    background: #fff;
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
  footer {
    display: flex;
    justify-content: flex-end;
    gap: 12px;
    margin-top: 6px;
  }
</style>
