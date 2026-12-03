<script lang="ts">
  import { onMount } from 'svelte';
  import { landingFor, NEXT_CASE_LABEL, OPEN_CASE_NOTICE } from './landing-text.js';

  interface Props {
    onstart?: () => void;
    /** Which case's words to show. Anything but 'night-desk' is Wakefield. */
    caseId?: string;
    /** Shows [ NEXT CASE ]. The parent decides from the saved markers. */
    nextCase?: boolean;
    /** Return false to refuse (the pane stays up); START and Enter then work again. */
    onnextcase?: () => boolean | void;
    /** Shows the one-line "a wakefield case is already open" notice. */
    openCaseNotice?: boolean;
  }
  let { onstart, caseId, nextCase = false, onnextcase, openCaseNotice = false }: Props = $props();
  const LANDING = $derived(landingFor(caseId));
  let go = $state<HTMLButtonElement>();
  let done = false;

  function start(): void {
    if (done) return; // Enter on the focused button fires a keydown and a click: count once
    done = true;
    onstart?.();
  }
  function next(): void {
    if (done) return;
    done = true;
    if (onnextcase?.() === false) done = false;
  }
  // Enter starts the game from the page or the START button. On the README link it must open the link instead.
  function onkey(e: KeyboardEvent): void {
    if (e.key !== 'Enter') return;
    const t = e.target;
    if (t instanceof Element && t !== document.body && t !== go) return;
    e.preventDefault();
    start();
  }
  onMount(() => go?.focus({ preventScroll: true }));
</script>

<svelte:window onkeydown={onkey} />

<!-- Shown once, before the installer. No motion: it is cut in and cut out. Text lives in landing-text.ts. -->
<section class="landing" aria-label="About this game">
  <div class="window">
    <h1>{LANDING.title}</h1>
    <p class="dim">{LANDING.tagline}</p>

    <div class="cols">
    <div>
    <h2>WHAT IT IS</h2>
    <p>{LANDING.what}</p>

    <h2>HOW TO PLAY</h2>
    <ol>
      {#each LANDING.steps as s}<li>{s}</li>{/each}
    </ol>
    </div>
    <div>
    <h2>WHAT YOU NEED</h2>
    <ul>
      {#each LANDING.needs as n}<li>{n}</li>{/each}
    </ul>

    <h2>HONEST LIMITS</h2>
    <p>{LANDING.honest}</p>
    <p><a href={LANDING.readmeUrl} target="_blank" rel="noopener noreferrer">{LANDING.readmeLabel}</a></p>
    </div>
    </div>

    <div class="actions">
      <button type="button" bind:this={go} onclick={start}>[ START ]</button>
      <span class="dim">or press Enter</span>
      {#if nextCase}<button type="button" class="next" onclick={next}>{NEXT_CASE_LABEL}</button>{/if}
      {#if openCaseNotice}<span class="dim" role="status" data-testid="open-case-notice">{OPEN_CASE_NOTICE}</span>{/if}
    </div>
  </div>
</section>

<style>
  .landing {
    position: absolute;
    inset: 0;
    z-index: 11;
    box-sizing: border-box;
    overflow-y: auto;
    display: flex;
    justify-content: center;
    padding: var(--s4);
    background: var(--bg);
    color: var(--text);
    font: 1rem/1.45 'Courier New', Courier, monospace;
  }
  .window {
    box-sizing: border-box;
    width: 76rem;
    max-width: 100%;
    height: fit-content;
    margin: auto 0;
    overflow: visible;
    padding: var(--s4) var(--s6);
    background: var(--panel-bg);
    border: var(--bevel-w) solid var(--bevel-hi);
    border-right-color: var(--bevel-lo);
    border-bottom-color: var(--bevel-lo);
    outline: var(--bevel-w) solid var(--panel-edge);
    outline-offset: calc(-2 * var(--bevel-w));
  }
  .cols {
    display: grid;
    grid-template-columns: 1fr 1fr;
    column-gap: var(--s6);
  }
  @media (max-width: 1100px) {
    .cols {
      grid-template-columns: 1fr;
    }
  }
  h1 {
    margin: 0;
    font: 2rem/1.2 'VT323', 'Courier New', monospace;
    letter-spacing: 0.05em;
    color: var(--accent);
  }
  h2 {
    margin: var(--s4) 0 var(--s1);
    font: 1.25rem/1.5rem 'VT323', 'Courier New', monospace;
    color: var(--accent);
  }
  p,
  ol,
  ul {
    margin: 0 0 var(--s2);
  }
  ol,
  ul {
    padding-left: 1.5rem;
  }
  li {
    margin-bottom: var(--s1);
  }
  .dim {
    color: var(--text-dim);
  }
  a {
    color: var(--accent);
  }
  .actions {
    display: flex;
    align-items: center;
    gap: var(--s3);
    margin-top: var(--s4);
    position: sticky;
    bottom: calc(-1 * var(--s4));
    padding: var(--s2) 0;
    background: var(--panel-bg);
  }
  button {
    font: 1.5rem 'VT323', 'Courier New', monospace;
    color: var(--text);
    background: var(--panel-edge);
    border: var(--bevel-w) solid var(--bevel-hi);
    border-right-color: var(--bevel-lo);
    border-bottom-color: var(--bevel-lo);
    border-radius: 0;
    padding: var(--s1) var(--s4);
    cursor: pointer;
  }
  button:active {
    border-color: var(--bevel-lo) var(--bevel-hi) var(--bevel-hi) var(--bevel-lo);
  }
</style>
