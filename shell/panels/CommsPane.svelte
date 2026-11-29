<script lang="ts">
  import { untrack } from 'svelte';
  import type { Contact, Message, MicState } from './comms/types';
  import { canStartMic, MIC_LABEL, presenceTooltip } from './comms/types';

  let {
    contacts,
    initialMessages = {},
    activeHandle = $bindable(''),
    inputVisible = true,
    micState = 'off',
    onmic,
    mailWaiting = false,
    onmailseen,
    locked = false,
    activeSpeaker = '',
    onattempt,
    onsubmit,
    onselect,
  }: {
    contacts: Contact[];
    initialMessages?: Record<string, Message[]>;
    activeHandle?: string;
    inputVisible?: boolean;
    micState?: MicState;
    /** The [ MIC ] button was pressed. */
    onmic?: () => void;
    /** A NEW MAIL line stays on screen until the parent clears this. */
    mailWaiting?: boolean;
    onmailseen?: () => void;
    /** Input is refused (textarea readonly, submit does nothing). The parent owns the rule. */
    locked?: boolean;
    /** Handle whose voice is playing now: its row is marked. */
    activeSpeaker?: string;
    /** A printable key or Enter was pressed while locked. At most once per ATTEMPT_BURST_MS. */
    onattempt?: () => void;
    onsubmit?: (text: string, handle: string) => void;
    onselect?: (handle: string) => void;
  } = $props();

  // Presentational state only. Game state lives in GameCore (design.md).
  // initialMessages seeds the threads once; later changes to the prop are deliberately ignored.
  let threads = $state<Record<string, Message[]>>(
    untrack(() => structuredClone($state.snapshot(initialMessages))),
  );
  let typing = $state<Record<string, boolean>>({});
  // Handles whose newest message is still receiving tokens.
  let streaming: Record<string, boolean> = {};
  let draft = $state('');
  // Authored messages that arrived while their contact was mid-stream. Shown after endMessage.
  const queued: Record<string, Message[]> = {};
  const ATTEMPT_BURST_MS = 1500;
  let lastAttempt = -Infinity;

  const current = $derived(activeHandle || contacts[0]?.handle || '');
  const anyTyping = $derived(Object.values(typing).some(Boolean));
  const thread = $derived(threads[current] ?? []);
  const micOn = $derived(micState === 'idle' || micState === 'listening' || micState === 'paused');
  const placeholder = $derived(
    micOn ? 'type or speak…' : micState === 'denied' ? 'type a message…' : 'type, or press [ MIC ] to talk',
  );
  // One dim line above the input ("NEW MAIL"). It stays until the player clicks it or sends a line: cut, never faded.
  let notice = $state('');

  /** Shows the one-line notice. Text is authored by the shell, never model output. */
  export function notify(text: string): void {
    notice = text;
  }

  /** Clears the notice only if it still shows `text` (a later notice is left alone). */
  export function clearNotice(text: string): void {
    if (notice === text) notice = '';
  }

  function nowLabel(): string {
    return new Date().toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
  }

  export function showTyping(handle: string): void {
    typing[handle] = true;
  }

  export function hideTyping(handle: string): void {
    typing[handle] = false;
  }

  /**
   * `token` must already have passed the stream filter (G4/G8). This pane renders text
   * as given and never filters it.
   *
   * The first piece replaces the typing indicator with a message block; later pieces extend it. */
  export function appendToken(handle: string, token: string): void {
    typing[handle] = false;
    if (!threads[handle]) threads[handle] = [];
    const list = threads[handle];
    if (streaming[handle] && list.length > 0) {
      list[list.length - 1].text += token;
    } else {
      list.push({ handle, time: nowLabel(), text: token, fromPlayer: false });
      streaming[handle] = true;
    }
  }

  /** Closes the open message for `handle`, then shows any authored messages that waited for it. */
  export function endMessage(handle: string): void {
    streaming[handle] = false;
    const waiting = queued[handle];
    if (!waiting?.length) return;
    delete queued[handle];
    if (!threads[handle]) threads[handle] = [];
    threads[handle].push(...waiting);
  }

  /**
   * An authored (not streamed) message. `m.text` must already have passed the stream filter.
   * If `m.handle` is mid-stream the message waits until endMessage, so tokens never land in it.
   */
  export function addMessage(m: Message): void {
    // A spoken player line ("YOU") belongs in the thread being shown, not in a thread of its own.
    const key = m.fromPlayer ? current : m.handle;
    if (streaming[key]) {
      (queued[key] ??= []).push(m);
      return;
    }
    if (!threads[key]) threads[key] = [];
    threads[key].push(m);
  }

  function select(handle: string) {
    activeHandle = handle;
    onselect?.(handle);
  }

  function submit() {
    const text = draft.trim();
    if (!text || locked || anyTyping || !current) return;
    if (!threads[current]) threads[current] = [];
    threads[current].push({ handle: 'YOU', time: nowLabel(), text, fromPlayer: true });
    endMessage(current);
    draft = '';
    notice = '';
    onsubmit?.(text, current);
  }

  function onkeydown(e: KeyboardEvent) {
    if (locked) {
      const printable = e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey;
      const now = Date.now();
      if ((printable || e.key === 'Enter') && now - lastAttempt >= ATTEMPT_BURST_MS) {
        lastAttempt = now;
        onattempt?.();
      }
    }
    // submit() refuses while locked, so Enter on a locked box does nothing but the attempt cue.
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      submit();
    }
  }
</script>

<section class="comms" aria-label="Comms">
  <!-- One list: presence and contact picker. Last-seen is never cut off. -->
  <ul class="presence contacts" aria-label="Contacts">
    {#each contacts as c (c.handle)}
      <li title={presenceTooltip(c)} class:online={c.online}>
        <button
          type="button"
          class:active={c.handle === current}
          class:speaking={c.handle === activeSpeaker}
          onclick={() => select(c.handle)}
        >
          <span class="dot" aria-hidden="true">{c.online ? '●' : '○'}</span>
          <span class="handle">{c.handle}</span>
          {#if !c.online && c.lastSeen}<span class="seen">— last seen {c.lastSeen}</span>{/if}
        </button>
      </li>
    {/each}
  </ul>

  <div class="thread" role="log" aria-live="polite" aria-relevant="additions">
    {#each thread as m, i}
      {#if i > 0 && thread[i - 1].handle !== m.handle}<hr />{/if}
      <div class="msg" class:player={m.fromPlayer}>
        <div class="meta"><span class="who">{m.handle}</span> <span class="time">({m.time})</span></div>
        <div class="text">{m.text}</div>
      </div>
    {/each}
    {#if typing[current]}
      <div class="typing">{current} is typing  <span class="caret">▌</span></div>
    {/if}
  </div>

  {#if mailWaiting}
    <button type="button" class="notice mail" onclick={() => onmailseen?.()}>✉ NEW MAIL — see INBOX</button>
  {/if}
  {#if notice}
    <button type="button" class="notice" onclick={() => (notice = '')}>{notice}</button>
  {/if}
  {#if inputVisible}
    <div class="input-row">
      <textarea
        rows="1"
        placeholder={placeholder}
        aria-label="Message"
        readonly={locked || anyTyping}
        aria-disabled={locked || anyTyping}
        bind:value={draft}
        {onkeydown}
      ></textarea>
      <button type="button" class="micbtn" disabled={!onmic || !canStartMic(micState)} onclick={() => onmic?.()}>[ MIC ]</button>
    </div>
    <div class="mic-line" data-mic={micState}>
      <span class="mic" class:listening={micState === 'listening'}>{micState === 'listening' ? '●' : '○'}</span>
      <span class="mic-label">{MIC_LABEL[micState]}</span>
    </div>
  {/if}
</section>

<style>
  .comms {
    display: flex;
    flex-direction: column;
    height: 100%;
    background: var(--panel-bg);
    color: var(--text);
    font: 1rem/1.4 'Courier New', Courier, monospace;
  }
  .presence {
    margin: 0;
    padding: 0;
    list-style: none;
    border-bottom: var(--bevel-w) solid var(--panel-edge);
  }
  .presence button {
    display: flex;
    flex-wrap: wrap;
    align-items: baseline;
    column-gap: var(--s2);
    width: 100%;
    min-height: var(--row-h);
    box-sizing: border-box;
    padding: var(--s1) var(--s2);
    text-align: left;
    background: none;
    border: 0;
    border-radius: 0;
    color: var(--text-dim);
    font: inherit;
    cursor: pointer;
  }
  .presence li.online button {
    color: var(--text);
  }
  .presence .dot {
    color: var(--text-dim);
  }
  .presence li.online .dot {
    color: var(--accent);
  }
  .presence .seen {
    font-size: 0.8125rem;
    color: var(--text-dim);
  }
  .presence button.speaking .handle {
    color: var(--accent);
  }
  .presence button.speaking .handle::after {
    content: ' ▸';
  }
  .presence button.active {
    background: var(--bevel-lo);
  }
  .presence button:hover {
    background: var(--panel-edge);
  }
  .presence button:active {
    background: var(--bevel-lo);
    padding-top: calc(var(--s1) + 1px);
  }
  .thread {
    flex: 1;
    min-height: 0;
    overflow-y: auto;
    padding: 0 var(--s2);
  }
  .msg {
    margin-top: var(--s2);
    padding-left: var(--s2);
    border-left: var(--bevel-w) solid var(--bevel-hi);
  }
  .msg.player {
    padding-left: 0;
    padding-right: var(--s2);
    border-left: 0;
    border-right: var(--bevel-w) solid var(--panel-edge);
    text-align: right;
  }
  .meta {
    font-size: 0.8125rem;
    color: var(--text-dim);
  }
  .who {
    font-family: 'VT323', 'Courier New', monospace;
    font-size: 1.25rem;
    line-height: 1;
    color: var(--accent);
  }
  .msg.player .who {
    color: var(--text-dim);
  }
  .text {
    white-space: pre-wrap;
    overflow-wrap: anywhere;
    color: var(--text);
  }
  hr {
    border: 0;
    border-top: var(--bevel-w) solid var(--panel-edge);
    margin: var(--s2) 0 0;
  }
  .typing {
    padding-top: var(--s2);
    color: var(--text-dim);
    white-space: pre;
  }
  .caret {
    animation: blink 1s steps(1) infinite;
  }
  @keyframes blink {
    50% {
      opacity: 0;
    }
  }
  @media (prefers-reduced-motion: reduce) {
    .caret {
      animation: none;
    }
  }
  .input-row {
    display: flex;
    align-items: center;
    gap: var(--s1);
    padding: var(--s1);
  }
  textarea {
    flex: 1;
    box-sizing: border-box;
    min-height: calc(var(--row-h) * 1.25);
    max-height: 5rem;
    resize: none;
    padding: var(--s1) var(--s2);
    background: var(--bg);
    color: var(--text);
    font: 1rem/1.4 'Courier New', Courier, monospace;
    border-radius: 0;
    border-style: solid;
    border-width: var(--bevel-w);
    border-color: var(--bevel-lo) var(--bevel-hi) var(--bevel-hi) var(--bevel-lo);
  }
  textarea::placeholder {
    color: var(--text-dim);
  }
  textarea[aria-disabled='true'] {
    opacity: 0.6;
  }
  .notice {
    margin: 0 var(--s1);
    padding: var(--s1) var(--s2);
    text-align: left;
    background: var(--bevel-lo);
    border: var(--bevel-w) solid var(--panel-edge);
    border-radius: 0;
    color: var(--accent);
    font: 1rem/1.4 'Courier New', Courier, monospace;
    cursor: pointer;
  }
  .notice.mail {
    display: block;
    width: calc(100% - 2 * var(--s1));
  }
  .micbtn {
    flex: none;
    padding: var(--s1) var(--s3);
    font: 1.25rem 'VT323', 'Courier New', monospace;
    color: var(--text);
    background: var(--panel-edge);
    border: var(--bevel-w) solid var(--bevel-hi);
    border-right-color: var(--bevel-lo);
    border-bottom-color: var(--bevel-lo);
    border-radius: 0;
    cursor: pointer;
  }
  .micbtn:active:not(:disabled) {
    border-color: var(--bevel-lo) var(--bevel-hi) var(--bevel-hi) var(--bevel-lo);
  }
  .micbtn:disabled {
    cursor: default;
    color: var(--text-dim);
  }
  .mic-line {
    padding: 0 var(--s2) var(--s1);
    color: var(--text);
    font-size: 0.875rem;
  }
  .mic {
    color: var(--text-dim);
  }
  .mic.listening {
    color: var(--signal);
  }
</style>
