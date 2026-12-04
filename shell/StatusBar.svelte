<script lang="ts">
  interface Props {
    /** 0..1, bytes received over total bytes from the manifest */
    progress?: number;
    /** model file being downloaded now */
    model?: string;
    /** all workers have posted ready */
    ready?: boolean;
    /** Date.now() at Beat 1 start; the session clock shows once set */
    sessionStart?: number;
    /** One static line of what to do now (from shell/app/hint.ts). Empty hides it. */
    hint?: string;
    /** The case is closed and the archive is open: nothing loads, so the strip says so. */
    closed?: boolean;
  }
  let { progress = 0, model = '', ready = false, sessionStart, hint = '', closed = false }: Props = $props();

  const CELLS = 20;
  let holding = $state(false);
  let done = $state(false);

  // After SYSTEM READY holds for 1 200 ms the bar gives way to the normal strip.
  $effect(() => {
    if (!ready) return;
    holding = true;
    const t = setTimeout(() => {
      holding = false;
      done = true;
    }, 1200);
    return () => clearTimeout(t);
  });

  // The session clock ticks here once the strip shows; the parent only passes the start time.
  let now = $state(Date.now());
  $effect(() => {
    if (!done || sessionStart === undefined) return;
    now = Date.now();
    const t = setInterval(() => (now = Date.now()), 1000);
    return () => clearInterval(t);
  });

  const pct = $derived(Math.round(Math.min(1, Math.max(0, ready ? 1 : progress)) * 100));
  const bar = $derived('█'.repeat(Math.floor((pct / 100) * CELLS)).padEnd(CELLS, '░'));
  const clock = $derived.by(() => {
    if (sessionStart === undefined) return '00:00:00';
    const s = Math.max(0, Math.floor((now - sessionStart) / 1000));
    return [Math.floor(s / 3600), Math.floor(s / 60) % 60, s % 60].map((n) => String(n).padStart(2, '0')).join(':');
  });
</script>

<footer class="status" data-slot="status">
  {#if closed}
    <span class="progress">[ archive open. case closed. ]</span>
  {:else if !done}
    <span class="progress">
      {#if holding}[ case files restored  {bar}  100%  |  SYSTEM READY ]{:else}[ restoring case files…  {bar}  {pct}%{model ? `  |  ${model}` : ''} ]{/if}
    </span>
  {:else}
    <span class="conn"><span class="dot">●</span> CONNECTED — relay.thehum.invalid</span>
    <span class="hint" data-testid="hint" role="status">{hint}</span>
    <span class="session">SESSION: {clock}</span>
  {/if}
</footer>

<style>
  .status {
    display: flex;
    justify-content: space-between;
    align-items: center;
    min-height: var(--row-h);
    flex: none;
    padding: 0 var(--s2);
    box-sizing: border-box;
    background: var(--panel-bg);
    border-top: var(--bevel-w) solid var(--bevel-hi);
    color: var(--text);
    font-family: 'Courier New', Courier, monospace;
    font-size: 0.8125rem;
    white-space: pre;
  }
  .hint {
    flex: 1;
    min-width: 0;
    padding: 0 var(--s4);
    white-space: normal;
    overflow-wrap: anywhere;
    text-align: center;
    color: var(--text);
    font-size: 1rem;
  }
  .dot {
    color: var(--verified);
    animation: blink 2s steps(1) infinite;
  }
  @keyframes blink {
    50% {
      opacity: 0;
    }
  }
</style>
