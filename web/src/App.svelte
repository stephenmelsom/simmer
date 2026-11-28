<script lang="ts">
  import { api } from "./lib/api";
  import type { ResolvedDashboard, SessionInfo } from "./lib/types";
  import StatusStrip from "./components/StatusStrip.svelte";
  import ConfigEditor from "./components/ConfigEditor.svelte";
  import TabBar from "./components/TabBar.svelte";
  import TabGrid from "./components/TabGrid.svelte";

  let session = $state<SessionInfo | null>(null);
  let dashboard = $state<ResolvedDashboard | null>(null);
  let loadError = $state<string | null>(null);
  let configOpen = $state(false);

  const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  let sweeping = $state(!reducedMotion);

  async function load() {
    try {
      const [s, d] = await Promise.all([
        api<SessionInfo>("/api/session"),
        api<ResolvedDashboard>("/api/dashboard"),
      ]);
      session = s;
      dashboard = d;
      document.documentElement.dataset.skin = d.skin;
    } catch (err) {
      loadError = (err as Error).message;
    }
  }
  load();

  // Active tab lives in the URL hash (#hunting): deep links + back button. An unknown
  // or missing hash — e.g. a tab removed by a config save — falls back to the first tab.
  let hash = $state(location.hash.slice(1));
  const tabs = $derived(dashboard?.tabs ?? []);
  const activeId = $derived(tabs.find((t) => t.id === hash)?.id ?? tabs[0]?.id ?? "");

  // Tabs mount on first visit, then stay mounted (hidden) so switching back is instant.
  let visited = $state(new Set<string>());
  $effect(() => {
    if (activeId && !visited.has(activeId)) visited = new Set([...visited, activeId]);
  });

  function selectTab(id: string) {
    location.hash = id; // fires hashchange
  }
</script>

<svelte:window onhashchange={() => (hash = location.hash.slice(1))} />

{#if sweeping}
  <div class="power-sweep" onanimationend={() => (sweeping = false)}></div>
{/if}

{#if loadError}
  <main class="boot">
    <p class="eyebrow">SIMMER</p>
    <p class="state-msg error">Couldn't reach the panel — {loadError}. Reload to try again.</p>
  </main>
{:else if !dashboard || !session}
  <main class="boot">
    <p class="eyebrow phosphor">SIMMER · INITIALIZING</p>
  </main>
{:else}
  <StatusStrip {session} homeAirport={dashboard.homeAirport} onOpenConfig={() => (configOpen = true)} />
  {#if tabs.length > 1}
    <TabBar {tabs} active={activeId} onSelect={selectTab} />
  {/if}
  <main>
  {#each tabs as tab (tab.id)}
    {#if visited.has(tab.id)}
      <TabGrid
        {tab}
        dashboardName={dashboard.name}
        homeAirport={dashboard.homeAirport}
        admin={session.admin}
        hidden={tab.id !== activeId}
      />
    {/if}
  {/each}
  </main>
  {#if configOpen && session.admin}
    <ConfigEditor onClose={() => (configOpen = false)} onSaved={load} />
  {/if}
{/if}

<style>
  .boot {
    min-height: 80vh;
    display: grid;
    place-items: center;
    text-align: center;
  }
</style>
