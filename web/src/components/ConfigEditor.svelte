<script lang="ts">
  import { api, postText, ApiError } from "../lib/api";

  let { onClose, onSaved }: { onClose: () => void; onSaved: () => void } = $props();

  let text = $state("");
  let original = $state("");
  let status = $state<"loading" | "ready" | "saving">("loading");
  let error = $state<string | null>(null);
  let lockout = $state(false);
  let notice = $state<string | null>(null);
  let box: HTMLTextAreaElement | null = $state(null);

  let dirty = $derived(text !== original);

  async function load() {
    try {
      const res = await api<{ yaml: string }>("/api/config/raw");
      text = res.yaml;
      original = res.yaml;
      status = "ready";
    } catch (err) {
      error = (err as Error).message;
      status = "ready";
    }
  }
  load();

  async function submit(opts: { force?: boolean; dryRun?: boolean } = {}) {
    if (status === "saving") return;
    status = "saving";
    error = null;
    lockout = false;
    notice = null;
    const qs = opts.dryRun ? "?dryRun=1" : opts.force ? "?force=1" : "";
    try {
      await postText(`/api/config/save${qs}`, text);
      if (opts.dryRun) {
        notice = "Valid — nothing applied.";
      } else {
        original = text;
        notice = "Saved — panel reloaded.";
        onSaved();
      }
      setTimeout(() => (notice = null), 3000);
    } catch (err) {
      error = (err as Error).message;
      lockout = err instanceof ApiError && err.code === "admin_lockout";
    } finally {
      status = "ready";
    }
  }

  const save = () => submit();
  const check = () => submit({ dryRun: true });

  function revert() {
    text = original;
    error = null;
    lockout = false;
    notice = null;
  }

  function close() {
    if (dirty && !confirm("Discard unsaved config changes?")) return;
    onClose();
  }

  /** YAML is indentation-sensitive, so Tab has to indent rather than move focus. */
  function onKeydown(e: KeyboardEvent) {
    if (e.key === "Tab") {
      e.preventDefault();
      const el = e.currentTarget as HTMLTextAreaElement;
      const { selectionStart: a, selectionEnd: b } = el;
      text = text.slice(0, a) + "  " + text.slice(b);
      queueMicrotask(() => el.setSelectionRange(a + 2, a + 2));
      return;
    }
    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "s") {
      e.preventDefault();
      save();
    }
  }

  $effect(() => {
    const onWindowKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") close();
    };
    window.addEventListener("keydown", onWindowKey);
    return () => window.removeEventListener("keydown", onWindowKey);
  });

  $effect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  });

  // Focusing a textarea puts the caret at the end, which scrolls a long config
  // out of sight. Open at the top, where the header comments are.
  $effect(() => {
    if (!box) return;
    box.focus();
    box.setSelectionRange(0, 0);
    box.scrollTop = 0;
  });
</script>

<div class="overlay" role="dialog" aria-modal="true" aria-label="Simmer configuration">
  <section class="panel sheet">
    <p class="eyebrow">
      <span>CONFIG · SIMMER.YAML</span>
      <span class="unsaved">{dirty ? "UNSAVED" : "SYNCED"}</span>
    </p>

    {#if error}
      <div class="banner error">
        <p class="state-msg error">{error}</p>
        {#if lockout}
          <button class="btn danger" onclick={() => submit({ force: true })}>APPLY ANYWAY</button>
        {/if}
      </div>
    {:else if notice}
      <p class="banner ok">{notice}</p>
    {/if}

    {#if status === "loading"}
      <p class="state-msg">Reading config…</p>
    {:else}
      <textarea
        class="data yaml"
        bind:this={box}
        bind:value={text}
        onkeydown={onKeydown}
        spellcheck="false"
        autocomplete="off"
        autocapitalize="off"
        aria-label="Configuration YAML"
      ></textarea>
    {/if}

    <div class="actions">
      <a class="link" href="/api/config/export" download>DOWNLOAD A COPY</a>
      <span class="spacer"></span>
      <button class="btn" onclick={check} disabled={status === "saving"}>CHECK</button>
      <button class="btn" onclick={revert} disabled={!dirty || status === "saving"}>REVERT</button>
      <button class="btn" onclick={close}>CLOSE</button>
      <button class="btn primary" onclick={save} disabled={!dirty || status === "saving"}>
        {status === "saving" ? "SAVING…" : "SAVE"}
      </button>
    </div>
    <p class="hint">Saved config applies immediately — no restart. Tab indents, {"⌘"}/Ctrl+S saves, Esc closes.</p>
  </section>
</div>

<style>
  .overlay {
    position: fixed;
    inset: 0;
    z-index: 20;
    background: rgba(4, 6, 8, 0.82);
    display: grid;
    place-items: stretch;
    padding: 20px;
  }

  .sheet {
    max-width: 1100px;
    width: 100%;
    margin: 0 auto;
    min-height: 0;
  }
  /* The sheet is a fixed frame; only the textarea scrolls. */
  .sheet:hover {
    transform: none;
  }

  .unsaved {
    font-family: var(--font-display);
    font-size: 10px;
    letter-spacing: 0.18em;
    font-weight: 400;
    color: var(--chart-ink-dim);
  }

  .banner {
    margin: 0 0 10px;
    padding: 8px 10px;
    border-radius: 4px;
    display: flex;
    align-items: center;
    gap: 12px;
    font-size: 13px;
  }
  .banner.error {
    background: rgba(226, 61, 75, 0.08);
    box-shadow: 0 0 0 1px var(--ifr);
  }
  .banner.ok {
    color: var(--vfr);
    box-shadow: 0 0 0 1px var(--vfr);
  }
  /* The message flexes; the recovery button keeps its width. */
  .banner .state-msg {
    flex: 1;
    margin: 0;
    padding: 0;
  }

  .yaml {
    flex: 1;
    min-height: 0;
    width: 100%;
    resize: none;
    padding: 12px;
    background: var(--panel-black);
    color: var(--chart-ink);
    border: 0;
    border-radius: 4px;
    box-shadow: 0 0 0 1px var(--bezel-line);
    font-size: 13px;
    line-height: 1.55;
    tab-size: 2;
    white-space: pre;
    overflow: auto;
  }
  .yaml:focus {
    outline: none;
    box-shadow: 0 0 0 1px var(--phosphor);
  }

  .actions {
    display: flex;
    align-items: center;
    gap: 8px;
    padding-top: 12px;
  }

  .spacer {
    flex: 1;
  }

  .link {
    font-family: var(--font-display);
    font-size: 10px;
    letter-spacing: 0.2em;
    color: var(--chart-ink-dim);
  }
  .link:hover {
    color: var(--phosphor);
    text-decoration: none;
  }

  .btn {
    font-family: var(--font-display);
    font-size: 10px;
    font-weight: 600;
    letter-spacing: 0.2em;
    padding: 7px 14px;
    color: var(--chart-ink);
    background: var(--panel-raised);
    border: 0;
    border-radius: 4px;
    box-shadow: 0 0 0 1px var(--bezel-line);
    cursor: pointer;
    transition: box-shadow 120ms ease, color 120ms ease;
  }
  .btn:hover:not(:disabled) {
    color: var(--phosphor);
    box-shadow: 0 0 0 1px var(--phosphor);
  }
  .btn:disabled {
    color: var(--chart-ink-dim);
    opacity: 0.5;
    cursor: default;
  }
  .btn.primary {
    color: var(--phosphor);
    box-shadow: 0 0 0 1px var(--phosphor);
  }
  .btn.primary:hover:not(:disabled) {
    text-shadow: 0 0 8px var(--phosphor-glow);
  }
  .btn.danger {
    flex: none;
    color: var(--ifr);
    box-shadow: 0 0 0 1px var(--ifr);
  }
  .btn.danger:hover:not(:disabled) {
    color: var(--ifr);
    box-shadow: 0 0 0 1px var(--ifr);
  }

  .hint {
    margin: 8px 0 0;
    font-size: 12px;
    color: var(--chart-ink-dim);
  }

  @media (max-width: 640px) {
    .overlay {
      padding: 0;
    }
    .sheet {
      border-radius: 0;
    }
    .actions {
      flex-wrap: wrap;
    }
    .hint {
      display: none;
    }
  }

  @media (prefers-reduced-motion: reduce) {
    .btn {
      transition: none;
    }
  }
</style>
