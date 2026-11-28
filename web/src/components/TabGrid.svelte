<script lang="ts">
  import type { Tab } from "../lib/types";
  import MetarBoard from "../widgets/MetarBoard.svelte";
  import HamConditions from "../widgets/HamConditions.svelte";
  import ServiceLinks from "../widgets/ServiceLinks.svelte";
  import ClockWeather from "../widgets/ClockWeather.svelte";
  import Hunting from "../widgets/Hunting.svelte";
  import Gamelands from "../widgets/Gamelands.svelte";
  import Regs from "../widgets/Regs.svelte";
  import Maps from "../widgets/Maps.svelte";
  import FlightCats from "../widgets/FlightCats.svelte";
  import WindyMap from "../widgets/WindyMap.svelte";
  import GrayLine from "../widgets/GrayLine.svelte";
  import SpaceWeather from "../widgets/SpaceWeather.svelte";
  import PotaSpots from "../widgets/PotaSpots.svelte";
  import Repeaters from "../widgets/Repeaters.svelte";
  import PskReporter from "../widgets/PskReporter.svelte";
  import BoardFeet from "../widgets/BoardFeet.svelte";
  import Species from "../widgets/Species.svelte";
  import ShopRef from "../widgets/ShopRef.svelte";

  let {
    tab,
    dashboardName,
    homeAirport,
    admin,
    hidden = false,
  }: { tab: Tab; dashboardName: string; homeAirport: string; admin: boolean; hidden?: boolean } = $props();
</script>

<div
  class="grid"
  id={`tabpanel-${tab.id}`}
  role="tabpanel"
  aria-labelledby={`tab-${tab.id}`}
  data-dashboard={dashboardName}
  data-tab={tab.id}
  {hidden}
>
  {#each tab.widgets as placement (placement.id)}
    <div
      class="cell"
      style:--gx={placement.grid_x + 1}
      style:--gy={placement.grid_y + 1}
      style:--gw={placement.w}
      style:--gh={placement.h}
    >
      {#if placement.widget === "metar"}
        <MetarBoard settings={placement.settings} />
      {:else if placement.widget === "solar"}
        <HamConditions settings={placement.settings} />
      {:else if placement.widget === "links"}
        <ServiceLinks settings={placement.settings} placementId={placement.id} />
      {:else if placement.widget === "clock"}
        <ClockWeather settings={placement.settings} {homeAirport} />
      {:else if placement.widget === "hunting"}
        <Hunting settings={placement.settings} />
      {:else if placement.widget === "gamelands"}
        <Gamelands settings={placement.settings} />
      {:else if placement.widget === "regs"}
        <Regs settings={placement.settings} />
      {:else if placement.widget === "maps"}
        <Maps settings={placement.settings} placementId={placement.id} />
      {:else if placement.widget === "flightcats"}
        <FlightCats settings={placement.settings} {homeAirport} />
      {:else if placement.widget === "windy"}
        <WindyMap settings={placement.settings} />
      {:else if placement.widget === "grayline"}
        <GrayLine settings={placement.settings} />
      {:else if placement.widget === "spaceweather"}
        <SpaceWeather settings={placement.settings} />
      {:else if placement.widget === "pota"}
        <PotaSpots settings={placement.settings} />
      {:else if placement.widget === "repeaters"}
        <Repeaters settings={placement.settings} />
      {:else if placement.widget === "pskreporter"}
        <PskReporter settings={placement.settings} placementId={placement.id} />
      {:else if placement.widget === "boardfeet"}
        <BoardFeet settings={placement.settings} />
      {:else if placement.widget === "species"}
        <Species settings={placement.settings} />
      {:else if placement.widget === "shopref"}
        <ShopRef settings={placement.settings} />
      {/if}
    </div>
  {/each}
  {#if tab.widgets.length === 0}
    <section class="panel empty">
      <p class="eyebrow">DASHBOARD · {dashboardName.toUpperCase()}{tab.title ? ` · ${tab.title.toUpperCase()}` : ""}</p>
      <p class="state-msg">
        {#if admin}
          This panel is dark — add a widget to get started. Open
          <span class="data">CONFIG</span> in the status strip to edit the config.
        {:else}
          This panel is dark — no widgets are configured for your group yet.
        {/if}
      </p>
    </section>
  {/if}
</div>

<style>
  .grid {
    display: grid;
    grid-template-columns: repeat(12, minmax(0, 1fr));
    grid-auto-rows: 88px;
    gap: 10px;
    padding: 14px;
    max-width: 1600px;
    margin: 0 auto;
  }

  /* An author-level display rule would otherwise beat the UA [hidden] style. */
  .grid[hidden] {
    display: none;
  }

  .cell {
    grid-column: var(--gx) / span var(--gw);
    grid-row: var(--gy) / span var(--gh);
    display: flex;
    min-width: 0;
  }

  .cell > :global(.panel) {
    flex: 1;
  }

  .empty {
    grid-column: 1 / -1;
  }

  /* Responsive: below tablet width the panel stacks; placement order wins. */
  @media (max-width: 840px) {
    .grid {
      grid-template-columns: 1fr;
      grid-auto-rows: auto;
    }
    .cell {
      grid-column: auto;
      grid-row: auto;
      min-height: calc(var(--gh) * 72px);
    }
  }
</style>
