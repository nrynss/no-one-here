<script lang="ts">
  import { onDestroy } from 'svelte';
  import { SLOT_COUNT, connectionLog, formatDuration, formatNumber, isFull, sessionIdFor } from './dialer/script';

  interface Props {
    /** Nine slots; `null` is empty. Slots fill in the order the case assigns them. */
    digits: ReadonlyArray<string | null>;
    /** Shows the "relay console offline" text block (case files still restoring). */
    offline?: boolean;
    /** Audio hook. ModemSoundscape lives elsewhere: the parent wires this to it. */
    play?: (cue: 'handshake' | 'ring') => void;
    /** Fired once the line has rung twice and answered: the parent starts the payoff voice. */
    onanswer?: (number: string) => void;
    /** Fired when DIAL is pressed on a full number. */
    ondial?: (number: string) => void;
    sessionId?: string;
    /** Milliseconds per typed character (40 chars/s = 25). */
    charMs?: number;
    /** Silence after LINE OPEN. */
    silenceMs?: number;
    /** Ring burst and gap lengths. */
    ringMs?: number;
    ringGapMs?: number;
  }

  let {
    digits,
    offline = false,
    play,
    onanswer,
    ondial,
    sessionId,
    charMs = 25,
    silenceMs = 2000,
    ringMs = 1000,
    ringGapMs = 2000,
  }: Props = $props();

  type Phase = 'idle' | 'dialling' | 'ringing' | 'connected';
  let phase = $state<Phase>('idle');
  let lines = $state<string[]>([]);
  let typing = $state('');
  let seconds = $state(0);
  let bluff = $state(false);
  let flashing = $state<Record<number, true>>({});

  const full = $derived(isFull(digits));
  const number = $derived(formatNumber(digits));
  const session = $derived(sessionId ?? sessionIdFor(number));

  // Brief accent flash on the slot that just received its value.
  let prev: Array<string | null> = [];
  const timers = new Set<ReturnType<typeof setTimeout>>();
  let dead = false;

  $effect(() => {
    const next = Array.from({ length: SLOT_COUNT }, (_, i) => digits[i] ?? null);
    next.forEach((v, i) => {
      if (v !== null && prev[i] == null && prev.length > 0) {
        flashing[i] = true;
        later(() => delete flashing[i], 100);
      }
    });
    prev = next;
  });

  function later(fn: () => void, ms: number) {
    const t = setTimeout(() => {
      timers.delete(t);
      fn();
    }, ms);
    timers.add(t);
  }
  const sleep = (ms: number) => new Promise<void>((r) => later(r, ms));

  let clock: ReturnType<typeof setInterval> | undefined;
  onDestroy(() => {
    dead = true;
    timers.forEach(clearTimeout);
    clearInterval(clock);
  });

  async function dial() {
    if (!full || phase !== 'idle') return;
    const dialled = number;
    phase = 'dialling';
    ondial?.(dialled);
    play?.('handshake');
    for (const line of connectionLog(dialled)) {
      typing = '';
      for (const ch of line) {
        typing += ch;
        await sleep(charMs);
        if (dead) return;
      }
      lines.push(line);
      typing = '';
    }
    await sleep(silenceMs);
    if (dead) return;
    phase = 'ringing';
    for (let i = 0; i < 2; i++) {
      play?.('ring');
      await sleep(ringMs + (i === 0 ? ringGapMs : 0));
      if (dead) return;
    }
    phase = 'connected';
    seconds = 0;
    clock = setInterval(() => (seconds += 1), 1000);
    onanswer?.(dialled);
  }
</script>

<section class="dialer" aria-label="DIALER">
  {#if phase === 'idle'}
    <div class="slots" role="group" aria-label="Relay number">
      {#each Array.from({ length: SLOT_COUNT }, (_, i) => i) as i (i)}
        <span class="slot" class:flash={flashing[i]} class:gap={i === 3 || i === 6} data-testid="slot">
          {#if digits[i] != null}<span class="digit">{digits[i]}</span>{:else}<span class="empty">_</span>{/if}
        </span>
      {/each}
    </div>
    <button type="button" class="dial" class:ready={full} disabled={!full} onclick={dial}>{full ? 'DIAL' : 'AWAITING SIGNAL'}</button>
    {#if offline}
      <p class="offline">RELAY CONSOLE OFFLINE — case files restoring…</p>
    {/if}
  {:else if phase !== 'connected'}
    <pre class="log" data-testid="log">{lines.join('\n')}{lines.length ? '\n' : ''}{typing}{#if phase === 'ringing'}
RINGING...{/if}</pre>
  {:else}
    <pre class="log final">CONNECTION ESTABLISHED
SESSION: {session}
DURATION: {formatDuration(seconds)}</pre>
    <button type="button" class="disconnect" onclick={() => (bluff = true)}>[DISCONNECT]</button>
    {#if bluff}
      <p class="bluff" role="alert">You can't hang up now. The line is open.</p>
    {/if}
  {/if}
</section>

<style>
  .dialer {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 12px;
    height: 100%;
    box-sizing: border-box;
    padding: 16px 8px;
    background: var(--panel-bg);
    color: var(--text);
    border: 1px solid var(--panel-edge);
    font-family: 'Courier New', 'Courier', monospace;
  }
  .slots {
    display: flex;
    gap: 4px;
  }
  .slot {
    display: flex;
    align-items: center;
    justify-content: center;
    box-sizing: border-box;
    width: 28px;
    height: 36px;
    background: var(--bg);
    border: 1px solid;
    border-color: var(--bevel-lo) var(--bevel-hi) var(--bevel-hi) var(--bevel-lo);
    font-family: 'VT323', 'Courier New', monospace;
    font-size: 24px;
  }
  .slot.gap {
    margin-left: 4px;
  }
  .slot.flash {
    background: var(--accent);
  }
  .empty {
    color: var(--text-dim);
  }
  .digit {
    color: var(--text);
  }
  .dial {
    width: 200px;
    height: 32px;
    background: var(--panel-bg);
    color: var(--text-dim);
    border: 1px solid var(--panel-edge);
    border-radius: 0;
    font-family: 'Fixedsys Excelsior', 'Courier New', monospace;
    font-size: 14px;
    cursor: default;
  }
  .dial.ready {
    color: var(--text);
    border-color: var(--bevel-hi);
    cursor: pointer;
  }
  .offline {
    margin: 0;
    font-size: 11px;
    color: var(--text-dim);
    text-align: center;
  }
  .log {
    align-self: stretch;
    margin: 0;
    font-family: 'Courier New', 'Courier', monospace;
    font-size: 12px;
    white-space: pre-wrap;
    color: var(--text);
  }
  .log.final {
    color: var(--verified);
  }
  .disconnect {
    background: transparent;
    color: var(--text-dim);
    border: 0;
    font: inherit;
    cursor: pointer;
  }
  .bluff {
    margin: 0;
    color: var(--alert);
    font-size: 12px;
  }
</style>
