<script lang="ts">
  import { onMount } from 'svelte';
  import { landingFor, NEXT_CASE_LABEL, OPEN_CASE_NOTICE, RESUME_LINE } from './landing-text.js';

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
    /** A saved case is open: shows the resume line. */
    resuming?: boolean;
  }
  let { onstart, caseId, nextCase = false, onnextcase, openCaseNotice = false, resuming = false }: Props = $props();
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
  <img class="bg" src="/landing/splash.webp" alt="" />
  <div class="window">
    <h1><img src="/landing/wordmark.png" alt={LANDING.title} width="748" height="114" /></h1>
    <p class="dim">{LANDING.tagline}</p>
    <p>{LANDING.intro}</p>

    <h2>{LANDING.caseName}</h2>
    <p>{LANDING.opening}</p>
    {#if resuming}<p data-testid="resume-line">{RESUME_LINE}</p>{/if}

    <div class="actions">
      <button type="button" bind:this={go} onclick={start}>[ START ]</button>
      <span class="dim">or press Enter</span>
      {#if nextCase}<button type="button" class="next" onclick={next}>{NEXT_CASE_LABEL}</button>{/if}
      {#if openCaseNotice}<span class="dim" role="status" data-testid="open-case-notice">{OPEN_CASE_NOTICE}</span>{/if}
    </div>

    <p>{LANDING.comms}</p>
    <p class="dim">{LANDING.meta}</p>
    <p>{LANDING.download}</p>

    <h2>HONEST LIMITS</h2>
    <p>{LANDING.honest}</p>
    <p><a href={LANDING.readmeUrl} target="_blank" rel="noopener noreferrer">{LANDING.readmeLabel}</a></p>

    <details>
      <summary>HOW TO PLAY</summary>
      <ol>
        {#each LANDING.steps as s}<li>{s}</li>{/each}
      </ol>
    </details>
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
    align-items: center;
    padding: var(--s4) var(--s6);
    background: var(--bg);
    color: var(--text);
    font: 1rem/1.45 'Courier New', Courier, monospace;
  }
  /* The splash fills the screen. Its left side is empty, so the text block sits there. */
  .bg {
    position: fixed;
    inset: 0;
    width: 100%;
    height: 100%;
    object-fit: cover;
    object-position: right center;
    pointer-events: none;
  }
  /* Scrim: a --panel-bg panel under all text, so text keeps 4.5:1 whatever the image does. */
  .window {
    position: relative;
    box-sizing: border-box;
    width: 38rem;
    max-width: 100%;
    height: fit-content;
    margin: auto 0;
    padding: var(--s4) var(--s6);
    background: color-mix(in srgb, var(--panel-bg) 94%, transparent);
    border: var(--bevel-w) solid var(--bevel-hi);
    border-right-color: var(--bevel-lo);
    border-bottom-color: var(--bevel-lo);
    outline: var(--bevel-w) solid var(--panel-edge);
    outline-offset: calc(-2 * var(--bevel-w));
  }
  h1 {
    margin: 0 0 var(--s2);
    line-height: 0;
  }
  h1 img {
    display: block;
    width: 100%;
    max-width: 22rem;
    height: auto;
    image-rendering: pixelated;
  }
  h2,
  summary {
    margin: var(--s3) 0 var(--s1);
    font: 1.25rem/1.5rem 'VT323', 'Courier New', monospace;
    color: var(--accent);
  }
  summary {
    cursor: pointer;
  }
  details {
    margin-top: var(--s2);
  }
  p,
  ol {
    margin: 0 0 var(--s2);
  }
  ol {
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
    flex-wrap: wrap;
    align-items: center;
    gap: var(--s3);
    margin: var(--s3) 0;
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
