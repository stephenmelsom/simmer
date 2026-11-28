<script lang="ts">
  import type { Tab } from "../lib/types";

  let { tabs, active, onSelect }: { tabs: Tab[]; active: string; onSelect: (id: string) => void } = $props();

  // Roving focus: arrows/Home/End move between tabs and activate them.
  function onKey(e: KeyboardEvent, i: number) {
    let next = i;
    if (e.key === "ArrowRight") next = (i + 1) % tabs.length;
    else if (e.key === "ArrowLeft") next = (i - 1 + tabs.length) % tabs.length;
    else if (e.key === "Home") next = 0;
    else if (e.key === "End") next = tabs.length - 1;
    else return;
    e.preventDefault();
    onSelect(tabs[next].id);
    document.getElementById(`tab-${tabs[next].id}`)?.focus();
  }
</script>

<nav class="tabbar" aria-label="Dashboard tabs">
  <div class="tabs" role="tablist">
    {#each tabs as tab, i (tab.id)}
      <button
        id={`tab-${tab.id}`}
        class="tab"
        class:active={tab.id === active}
        role="tab"
        aria-selected={tab.id === active}
        aria-controls={`tabpanel-${tab.id}`}
        tabindex={tab.id === active ? 0 : -1}
        onclick={() => onSelect(tab.id)}
        onkeydown={(e) => onKey(e, i)}
      >
        {tab.title}
      </button>
    {/each}
  </div>
</nav>

<style>
  .tabbar {
    border-bottom: 1px solid var(--bezel-line);
    background: var(--panel-black);
  }

  .tabs {
    display: flex;
    gap: 2px;
    max-width: 1600px;
    margin: 0 auto;
    padding: 0 14px;
    overflow-x: auto;
    scrollbar-width: none;
  }
  .tabs::-webkit-scrollbar {
    display: none;
  }

  .tab {
    flex: none;
    font-family: var(--font-display);
    font-size: 11px;
    letter-spacing: 0.22em;
    text-transform: uppercase;
    color: var(--chart-ink-dim);
    background: none;
    border: 0;
    border-bottom: 2px solid transparent;
    padding: 11px 16px 9px;
    cursor: pointer;
  }
  .tab:hover {
    color: var(--chart-ink);
  }
  .tab.active {
    color: var(--phosphor);
    border-bottom-color: var(--phosphor);
    text-shadow: 0 0 8px var(--phosphor-glow);
  }
  .tab:focus-visible {
    outline: 1px solid var(--phosphor);
    outline-offset: -3px;
  }
</style>
