<script lang="ts">
  import { untrack } from 'svelte';
  import type { Contact, Message, MicState } from './comms/types';
  import { presenceLabel, presenceTooltip } from './comms/types';

  let {
    contacts,
    initialMessages = {},
    activeHandle = $bindable(''),
    inputVisible = true,
    micState = 'off',
    onsubmit,
    onselect,
  }: {
    contacts: Contact[];
    initialMessages?: Record<string, Message[]>;
    activeHandle?: string;
    inputVisible?: boolean;
    micState?: MicState;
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

  const current = $derived(activeHandle || contacts[0]?.handle || '');
  const anyTyping = $derived(Object.values(typing).some(Boolean));
  const thread = $derived(threads[current] ?? []);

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

  export function endMessage(handle: string): void {
    streaming[handle] = false;
  }

  /** `m.text` must already have passed the stream filter. This pane never filters. */
  export function addMessage(m: Message): void {
    if (!threads[m.handle]) threads[m.handle] = [];
    threads[m.handle].push(m);
  }

  function select(handle: string) {
    activeHandle = handle;
    onselect?.(handle);
  }

  function submit() {
    const text = draft.trim();
    if (!text || anyTyping || !current) return;
    if (!threads[current]) threads[current] = [];
    threads[current].push({ handle: 'YOU', time: nowLabel(), text, fromPlayer: true });
    streaming[current] = false;
    draft = '';
    onsubmit?.(text, current);
  }

  function onkeydown(e: KeyboardEvent) {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      submit();
    }
  }
</script>

<section class="comms" aria-label="Comms">
  <ul class="presence" aria-label="Users online">
    {#each contacts as c (c.handle)}
      <li title={presenceTooltip(c)} class:online={c.online}>
        <span class="dot" aria-hidden="true">{c.online ? '●' : '○'}</span>
        {presenceLabel(c)}
      </li>
    {/each}
  </ul>

  <div class="body">
    <ul class="contacts" aria-label="Contacts">
      {#each contacts as c (c.handle)}
        <li>
          <button type="button" class:active={c.handle === current} onclick={() => select(c.handle)}>
            {c.handle}
          </button>
        </li>
      {/each}
    </ul>

    <div class="thread" role="log" aria-live="polite" aria-relevant="additions">
      {#each thread as m, i}
        {#if i > 0 && thread[i - 1].handle !== m.handle}<hr />{/if}
        <div class="msg" class:player={m.fromPlayer}>
          <div class="meta">{m.handle} ({m.time})</div>
          <div class="text">{m.text}</div>
        </div>
      {/each}
      {#if typing[current]}
        <div class="typing">{current} is typing  <span class="caret">▌</span></div>
      {/if}
    </div>
  </div>

  {#if inputVisible}
    <div class="input-row">
      <textarea
        rows="1"
        placeholder="type a message…"
        aria-label="Message"
        readonly={anyTyping}
        aria-disabled={anyTyping}
        bind:value={draft}
        {onkeydown}
      ></textarea>
      {#if micState !== 'off'}
        <span class="mic" class:listening={micState === 'listening'} aria-hidden="true"
          >{micState === 'listening' ? '●' : '○'}</span
        >
      {/if}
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
    font: 12px 'Courier New', Courier, monospace;
  }
  .presence {
    display: flex;
    gap: 12px;
    height: 20px;
    line-height: 20px;
    margin: 0;
    padding: 0 6px;
    list-style: none;
    overflow: hidden;
    white-space: nowrap;
    border-bottom: 1px solid var(--panel-edge);
    color: var(--text-dim);
  }
  .presence .dot {
    color: var(--text-dim);
  }
  .presence li.online {
    color: var(--text);
  }
  .presence li.online .dot {
    color: var(--accent);
  }
  .body {
    display: flex;
    flex: 1;
    min-height: 0;
  }
  .contacts {
    margin: 0;
    padding: 0;
    list-style: none;
    width: 96px;
    border-right: 1px solid var(--panel-edge);
  }
  .contacts button {
    width: 100%;
    text-align: left;
    background: none;
    border: 0;
    border-radius: 0;
    color: var(--text-dim);
    font: inherit;
    padding: 2px 6px;
    cursor: pointer;
  }
  .contacts button.active {
    color: var(--text);
    background: var(--bevel-lo);
  }
  button:focus-visible,
  textarea:focus-visible {
    outline: 1px solid var(--accent);
  }
  .thread {
    flex: 1;
    overflow-y: auto;
    padding: 0 6px;
  }
  .msg {
    padding-top: 4px;
  }
  .msg.player {
    text-align: right;
  }
  .meta {
    color: var(--text-dim);
    font-size: 11px;
  }
  .text {
    white-space: pre-wrap;
    color: var(--text);
  }
  hr {
    border: 0;
    border-top: 1px solid var(--panel-edge);
    margin: 4px 0 0;
  }
  .typing {
    padding-top: 4px;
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
    gap: 4px;
    padding: 2px;
  }
  textarea {
    flex: 1;
    box-sizing: border-box;
    min-height: 32px;
    max-height: 80px;
    resize: none;
    background: var(--bg);
    color: var(--text);
    font: 12px 'Courier New', Courier, monospace;
    border-radius: 0;
    border-style: solid;
    border-width: 1px;
    border-color: var(--bevel-lo) var(--bevel-hi) var(--bevel-hi) var(--bevel-lo);
  }
  textarea::placeholder {
    color: var(--text-dim);
  }
  textarea[aria-disabled='true'] {
    opacity: 0.5;
  }
  .mic {
    color: var(--text-dim);
  }
  .mic.listening {
    color: var(--alert);
  }
</style>
