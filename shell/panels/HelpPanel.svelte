<script lang="ts">
  interface Props {
    onclose?: () => void;
  }
  import { onMount } from 'svelte';
  let { onclose }: Props = $props();
  let ok = $state<HTMLButtonElement>();
  onMount(() => ok?.focus());
</script>

<svelte:window onkeydown={(e) => e.key === 'Escape' && onclose?.()} />

<!-- Optional help. Nothing in the game depends on this text. It is cut in and out in one frame. -->
<div class="help" role="dialog" aria-label="Help">
  <h3>HELP</h3>
  <ul>
    <li>type to the contacts. say hi.</li>
    <li>talk: press [ MIC ] and speak. wait for them to finish first.</li>
    <li>if nothing happens, say hi.</li>
    <li>check INBOX, FAX and ARCHIVE for what they send.</li>
    <li>when all nine slots fill, press DIAL.</li>
    <li>the contacts will not answer while they talk. wait for them.</li>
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
