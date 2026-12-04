<script lang="ts">
  import { onMount } from 'svelte';
  import { errorTone } from '../audio/ModemSoundscape.js';
  import { DESK_PHONE_STEP, detectOs, hasWebGpu, isDeskCase, modemLabel, padLine, verifyExchange } from './installer-steps.js';

  interface Props {
    onevent?: (e: { type: 'installer-complete' }) => void;
    /** 'night-desk' adds the desk phone check. Wakefield (the default) is unchanged. */
    caseId?: string;
  }
  let { onevent, caseId }: Props = $props();

  type Line = { text: string; result?: string; cls?: string };
  let lines = $state<Line[]>([]);
  let typing = $state<string | null>(null);
  let separator = $state(false);
  let ready = $state(false);
  let prompt = $state(false);

  const CHAR_MS = 25; // 40 characters per second
  const reduced = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
  let dead = false;
  const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

  async function typeOut(text: string): Promise<void> {
    if (reduced) return;
    typing = '';
    for (const ch of text) {
      if (dead) return;
      typing += ch;
      await sleep(CHAR_MS);
    }
  }

  async function step(label: string, result: () => Promise<Pick<Line, 'result' | 'cls'>>): Promise<void> {
    const text = padLine(label);
    await typeOut(text);
    if (dead) return;
    await sleep(200);
    const r = await result();
    if (dead) return;
    typing = null;
    lines.push({ text, ...r });
  }

  async function run(): Promise<void> {
    const nav = navigator as Navigator & { connection?: { effectiveType?: string }; gpu?: { requestAdapter(): Promise<unknown> } };
    await step('Detecting operating system', async () => ({ result: `${detectOs(nav.userAgent)}  ✓` }));
    await step('Checking DirectX version', async () => ({ result: 'DirectX 8.1 or later  ✓' }));
    await step('Checking modem', async () => ({ result: `${modemLabel(nav.connection?.effectiveType)}  ✓` }));
    if (isDeskCase(caseId)) await step(DESK_PHONE_STEP.label, async () => ({ result: DESK_PHONE_STEP.result }));
    await step('Checking WebGPU acceleration', async () => {
      if (await hasWebGpu(nav)) return { result: 'WebGPU: OK  ✓' };
      errorTone();
      return { result: '3D acceleration unavailable — archive mode  ⚠', cls: 'alert' };
    });
    // One in-fiction line before the browser's own position prompt, so the prompt has a reason.
    const why = 'local exchange check needs your approximate position. nothing is stored.';
    await typeOut(why);
    if (dead) return;
    typing = null;
    lines.push({ text: why, cls: 'dim' });
    await step('Verifying local exchange', async () => {
      const city = await verifyExchange(nav.geolocation, undefined, nav.permissions as never);
      return city ? { result: `Exchange verified — ${city}  ✓` } : { result: 'Exchange lookup failed — routing blind  ✓', cls: 'dim' };
    });
    if (dead) return;
    await sleep(400);
    separator = true;
    ready = true;
    prompt = true;
  }

  function finish(): void {
    if (!prompt || dead) return;
    dead = true;
    onevent?.({ type: 'installer-complete' });
  }

  onMount(() => {
    void run();
    return () => {
      dead = true;
    };
  });
</script>

<svelte:window onkeydown={finish} onclick={finish} />

<section class="installer" aria-label="Client installer">
  <div class="window">
  {#each lines as l}
    <div class="line"><span>{l.text}</span><span class={l.cls}>{l.result}</span></div>
  {/each}
  {#if typing !== null}
    <div class="line"><span>{typing}</span><span class="cursor">█</span></div>
  {/if}
  {#if separator}
    <div class="line">{'─'.repeat(69)}</div>
  {/if}
  {#if ready}
    <div class="line ready">THE HUM — CLIENT v2.4.1 READY</div>
  {/if}
  {#if prompt}
    <div class="line press">Press any key to continue</div>
  {/if}
  </div>
</section>

<style>
  /* A centred setup window in the middle of the client, not text in a corner. */
  .installer {
    position: absolute;
    inset: 0;
    z-index: 10;
    box-sizing: border-box;
    display: flex;
    align-items: center;
    justify-content: center;
    padding: var(--s4);
    background: var(--bg);
    color: var(--text);
    font-family: 'VT323', 'Courier New', monospace;
    font-size: 1.5rem;
    line-height: 1.35;
  }
  @media (max-width: 1280px) {
    .installer {
      font-size: 1.25rem;
    }
  }
  .window {
    box-sizing: border-box;
    width: 116ch; /* the longest result line, so the window does not resize while it types */
    min-height: 11lh;
    max-width: 100%;
    max-height: 100%;
    overflow: hidden;
    padding: var(--s4) var(--s6);
    background: var(--panel-bg);
    border: var(--bevel-w) solid var(--bevel-hi);
    border-right-color: var(--bevel-lo);
    border-bottom-color: var(--bevel-lo);
    outline: var(--bevel-w) solid var(--panel-edge);
    outline-offset: calc(-2 * var(--bevel-w));
  }
  .line {
    white-space: pre;
  }
  .dim {
    color: var(--text-dim);
  }
  .alert {
    color: var(--alert);
  }
  .ready {
    color: var(--accent);
    text-align: center;
    margin-top: var(--s2);
  }
  .press {
    text-align: center;
    animation: blink 800ms steps(1) infinite;
  }
  .cursor {
    animation: blink 1000ms steps(1) infinite;
  }
  @keyframes blink {
    0%,
    60% {
      opacity: 1;
    }
    60.01%,
    100% {
      opacity: 0;
    }
  }
</style>
