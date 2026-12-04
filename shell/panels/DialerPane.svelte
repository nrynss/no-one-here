<script lang="ts">
  import { onDestroy } from 'svelte';
  import { SLOT_COUNT, connectionLog, countWord, formatDuration, formatNumber, groupLabelsFor, isFull, sessionIdFor } from './dialer/script';

  interface Props {
    /** `slots` slots (nine by default); `null` is empty. Slots fill in the order the case assigns them. */
    digits: ReadonlyArray<string | null>;
    /** Shows the "relay console offline" text block (case files still restoring). Same as `ready={false}`. */
    offline?: boolean;
    /** The case is closed and the archive is open: a settled state, no loading wording. */
    closed?: boolean;
    /** Case files are restored. Wins over `offline` when given. */
    ready?: boolean;
    /** Slot count: three per group. Nine (Wakefield) unless the case says otherwise. */
    slots?: number;
    /** Someone is ringing the player (the ring-back). Shows INCOMING and [ ANSWER ]; the parent owns the ring sound. */
    incoming?: boolean;
    /** Fired when [ ANSWER ] is pressed. */
    onpickup?: () => void;
    /** How many of the recovered groups have arrived. */
    groupsFilled?: number;
    /** One line under the slots naming the evidence that earned the last group. Empty shows nothing. */
    confirmation?: string;
    /** Dim label above each group of three slots: position only, never the evidence. */
    groupLabels?: string[];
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
    /** The camera dock under this column is in use. Only then does the column keep room for it. */
    dock?: boolean;
  }

  let {
    digits,
    offline = false,
    closed = false,
    ready,
    groupsFilled = 0,
    confirmation = '',
    groupLabels,
    slots = SLOT_COUNT,
    incoming = false,
    dock = false,
    onpickup,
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

  const isReady = $derived(ready ?? !offline);
  const groupCount = $derived(slots / 3);
  const labels = $derived(groupLabels ?? groupLabelsFor(slots));
  const groups = $derived(Math.min(groupCount, Math.max(0, Math.floor(groupsFilled))));

  const full = $derived(!closed && isFull(digits, slots));
  const number = $derived(formatNumber(digits, slots));
  const session = $derived(sessionId ?? sessionIdFor(number));

  // Brief accent flash on the slot that just received its value.
  let prev: Array<string | null> = [];
  const timers = new Set<ReturnType<typeof setTimeout>>();
  let dead = false;

  $effect(() => {
    const next = Array.from({ length: slots }, (_, i) => digits[i] ?? null);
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

<section class="dialer" class:dock aria-label="DIALER">
  <div class="stack">
  {#if incoming && phase === 'idle'}
    <p class="confirm" role="status" data-testid="incoming">INCOMING</p>
    <button type="button" class="dial ready" onclick={() => onpickup?.()}>[ ANSWER ]</button>
  {:else if phase === 'idle'}
    <div class="slots" role="group" aria-label="Relay number">
      {#each Array.from({ length: groupCount }, (_, n) => n) as g (g)}
        <div class="group">
          <span class="glabel" aria-hidden="true">{labels[g] ?? ''}</span>
          <div class="cells">
            {#each [0, 1, 2] as k (k)}
              {@const i = g * 3 + k}
              <span class="slot" class:flash={flashing[i]} data-testid="slot">
                {#if digits[i] != null}<span class="digit">{digits[i]}</span>{:else}<span class="empty">_</span>{/if}
              </span>
            {/each}
          </div>
        </div>
      {/each}
    </div>
    <p class="confirm" role="status" data-testid="confirm">{confirmation}</p>
    <button type="button" class="dial" class:ready={full} disabled={!full} onclick={dial}>{full ? 'DIAL' : 'AWAITING SIGNAL'}</button>
    <p class="console" class:online={isReady}>
      {#if closed}CASE CLOSED{:else if isReady && full}all {countWord(groupCount)} groups in. press DIAL.{:else if isReady}RELAY CONSOLE ONLINE — {groups} of {groupCount} groups{:else}RELAY CONSOLE OFFLINE — case files restoring…{/if}
    </p>
  {:else if phase !== 'connected'}
    <pre class="log" data-testid="log">{lines.join('\n')}{lines.length ? '\n' : ''}{typing}{#if phase === 'ringing'}
RINGING...{/if}</pre>
  {:else}
    <div class="connected">
      <pre class="log final">CONNECTION ESTABLISHED
SESSION: {session}
DURATION: {formatDuration(seconds)}</pre>
    </div>
    <button type="button" class="disconnect" onclick={() => (bluff = true)}>[DISCONNECT]</button>
    {#if bluff}
      <p class="bluff" role="alert">You can't hang up now. The line is open.</p>
    {/if}
  {/if}
  </div>
</section>

<style>
  /* The bottom of this column belongs to the camera dock: --cam-h plus the close button and padding. */
  .dialer {
    display: flex;
    flex-direction: column;
    height: 100%;
    box-sizing: border-box;
    padding: var(--s4) var(--s2);
    overflow-y: auto;
    background: var(--panel-bg);
    color: var(--text);
    font: 1rem/1.4 'Courier New', 'Courier', monospace;
  }
  .dialer.dock { padding-bottom: calc(var(--cam-h) + var(--s6) + 3rem); }
  /* margin: auto centres the stack in the free space and still scrolls from the top when it is taller. */
  .stack {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: var(--s4);
    margin: auto 0;
  }
  .slots {
    display: flex;
    flex-wrap: wrap;
    justify-content: center;
    gap: var(--s3);
  }
  .group {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: var(--s1);
  }
  .glabel {
    font: 1.25rem/1 'VT323', 'Courier New', monospace;
    color: var(--text-dim);
  }
  .cells {
    display: flex;
    gap: var(--s1);
  }
  .slot {
    display: flex;
    align-items: center;
    justify-content: center;
    box-sizing: border-box;
    width: 2rem;
    height: 3rem;
    background: var(--bg);
    border: var(--bevel-w) solid;
    border-color: var(--bevel-lo) var(--bevel-hi) var(--bevel-hi) var(--bevel-lo);
    font: 2rem/1 'VT323', 'Courier New', monospace;
  }
  .slot.flash {
    background: var(--accent);
  }
  .slot.flash .digit {
    color: var(--bg);
  }
  .empty {
    color: var(--text-dim);
  }
  .digit {
    color: var(--text);
  }
  .dial,
  .disconnect {
    width: 100%;
    max-width: 20rem;
    min-height: calc(var(--row-h) * 1.5);
    background: var(--panel-bg);
    color: var(--text-dim);
    border: var(--bevel-w) solid var(--panel-edge);
    border-radius: 0;
    font: 1rem 'Fixedsys Excelsior', 'Courier New', monospace;
    cursor: default;
  }
  .dial.ready,
  .disconnect {
    color: var(--text);
    border-color: var(--bevel-hi) var(--bevel-lo) var(--bevel-lo) var(--bevel-hi);
    cursor: pointer;
  }
  .dial.ready:hover,
  .disconnect:hover {
    background: var(--panel-edge);
  }
  .dial.ready:active,
  .disconnect:active {
    border-color: var(--bevel-lo) var(--bevel-hi) var(--bevel-hi) var(--bevel-lo);
    padding-top: 1px;
  }
  .confirm {
    margin: 0;
    min-height: 1.4em; /* the empty live region keeps its row, so the slots do not jump */
    color: var(--verified);
    text-align: center;
  }
  .console {
    margin: 0;
    font-size: 0.8125rem;
    color: var(--text-dim);
    text-align: center;
  }
  .console.online {
    color: var(--verified);
  }
  .log {
    align-self: stretch;
    margin: 0;
    font: 1rem/1.4 'Courier New', 'Courier', monospace;
    white-space: pre-wrap;
    overflow-wrap: anywhere;
    color: var(--text);
  }
  .connected {
    align-self: stretch;
    padding: var(--s3);
    background: var(--bg);
    border: var(--bevel-w) solid;
    border-color: var(--bevel-lo) var(--bevel-hi) var(--bevel-hi) var(--bevel-lo);
  }
  .log.final {
    color: var(--verified);
  }
  .bluff {
    margin: 0;
    color: var(--alert);
  }
</style>
