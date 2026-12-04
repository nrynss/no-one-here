<script lang="ts">
  interface Props {
    onclose?: () => void;
    /** 'night-desk' names its own first contact and four groups. Anything else is Wakefield. */
    caseId?: string;
  }
  import { onMount } from 'svelte';
  import { caseWords } from './landing-text.js';
  import { closeLabel } from '../app/hint.js';
  let { onclose, caseId }: Props = $props();
  const words = $derived(caseWords(caseId));
  const close = $derived(closeLabel(caseId === 'night-desk'));
  let ok = $state<HTMLButtonElement>();
  onMount(() => ok?.focus());
</script>

<svelte:window onkeydown={(e) => e.key === 'Escape' && onclose?.()} />

<!-- Optional help. Nothing in the game depends on this text. It is cut in and out in one frame. -->
<div class="help" role="dialog" aria-label="Help">
  <h3>HELP</h3>
  <ul>
    <li>say hi to {words.contact} and press Enter. ask who it is.</li>
    <li>if nothing happens, say hi. you can write to {words.names}: pick a name in COMMS.</li>
    <li>when they send something, press the button under their line.</li>
    <li>read it, then tell them what it says. they act on what you say.</li>
    <li>stuck? press [ NEED A HINT? ]. the first hint names a place. the second narrows it.</li>
    <li>talk: press [ MIC ] and speak. wait for them to finish first.</li>
    <li>when all {words.groups} groups are in, press DIAL, or say dial, call, ring or connect. then {close}, or stay.</li>
  </ul>
  <button type="button" bind:this={ok} onclick={() => onclose?.()}>[ OK ]</button>
</div>

<style>
  .help {
    position: absolute;
    top: 3.5rem;
    right: var(--s4);
    z-index: 30;
    width: 26rem;
    max-width: calc(100% - 2 * var(--s4));
    box-sizing: border-box;
    padding: var(--s3);
    background: var(--panel-bg);
    color: var(--text);
    font: 1rem/1.4 'Courier New', Courier, monospace;
    border: var(--bevel-w) solid var(--bevel-hi);
    border-right-color: var(--bevel-lo);
    border-bottom-color: var(--bevel-lo);
    outline: var(--bevel-w) solid var(--panel-edge);
    outline-offset: calc(-2 * var(--bevel-w));
  }
  h3 {
    margin: 0 0 var(--s2);
    font: 1.25rem/1.5rem 'VT323', 'Courier New', monospace;
    color: var(--accent);
  }
  ul {
    margin: 0 0 var(--s3);
    padding-left: 1.25rem;
  }
  button {
    font: 1.25rem 'VT323', 'Courier New', monospace;
    color: var(--text);
    background: var(--panel-edge);
    border: var(--bevel-w) solid var(--bevel-hi);
    border-right-color: var(--bevel-lo);
    border-bottom-color: var(--bevel-lo);
    border-radius: 0;
    padding: var(--s1) var(--s3);
    cursor: pointer;
  }
</style>
