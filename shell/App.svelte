<script lang="ts">
  import { ModemSoundscape } from './audio/ModemSoundscape.js';
  import InstallerPane from './panels/InstallerPane.svelte';
  import StatusBar from './StatusBar.svelte';

  // The game loop (Group 11) will own these and feed the status bar from worker progress.
  let installed = $state(false);
  let progress = $state(0);
  let model = $state('');
  let ready = $state(false);
  // shortcut: session starts at mount; Group 11 sets it to the Beat 1 start.
  const sessionStart = Date.now();
  const modem = new ModemSoundscape();

  function onInstaller(e: { type: 'installer-complete' }): void {
    if (e.type !== 'installer-complete') return;
    installed = true;
    modem.play(); // runs inside the keypress, so the browser allows audio
  }

  const slots = [
    { id: 'comms', title: '☎ COMMS' },
    { id: 'inbox', title: '✉ INBOX' },
    { id: 'dialer', title: '☏ DIALER' },
    { id: 'archive', title: '▤ ARCHIVE' },
  ];
</script>

<main class="client">
  <header class="title">THE HUM — CLIENT v2.4.1</header>
  <nav class="menu"><span>FILE</span><span>CONNECT</span><span>ARCHIVE</span><span>HELP</span></nav>
  <div class="panels">
    {#each slots as s}
      <section class="slot slot-{s.id}" data-slot={s.id}>
        <h2>{s.title}</h2>
        <div class="body" data-slot-body={s.id}></div>
      </section>
    {/each}
    <!-- Floating overlay, top-right of the client. Appears only at the Beat 7 camera grant. -->
    <div class="surveillance" data-slot="surveillance"></div>
    {#if !installed}
      <InstallerPane onevent={onInstaller} />
    {/if}
  </div>
  <StatusBar {progress} {model} {ready} {sessionStart} />
</main>

<style>
  .client {
    position: absolute;
    left: 50%;
    top: 50%;
    width: 1024px;
    height: 680px;
    transform: translate(-50%, -50%);
    display: flex;
    flex-direction: column;
    background: var(--panel-bg);
    border: 1px solid var(--bevel-hi);
    border-right-color: var(--bevel-lo);
    border-bottom-color: var(--bevel-lo);
    font-family: 'Courier New', Courier, monospace;
  }
  .title {
    height: 24px;
    line-height: 24px;
    padding: 0 8px;
    background: var(--panel-edge);
    font-family: 'VT323', 'Courier New', monospace;
    font-size: 16px;
  }
  .menu {
    display: flex;
    gap: 16px;
    height: 20px;
    line-height: 20px;
    padding: 0 8px;
    font-size: 12px;
    color: var(--text-dim);
    border-bottom: 1px solid var(--bevel-lo);
  }
  .panels {
    position: relative;
    flex: 1;
    display: grid;
    grid-template-columns: 320px 384px 320px;
    grid-template-rows: 304px 304px; /* 24 + 20 + 608 + 28 = 680 (shell-ux §1.1) */
    grid-template-areas:
      'comms inbox dialer'
      'comms archive dialer';
  }
  .slot {
    display: flex;
    flex-direction: column;
    min-width: 0;
    min-height: 0;
    border: 1px solid var(--bevel-lo);
    border-right-color: var(--bevel-hi);
    border-bottom-color: var(--bevel-hi);
    background: var(--panel-bg);
  }
  .slot-comms { grid-area: comms; }
  .slot-inbox { grid-area: inbox; }
  .slot-dialer { grid-area: dialer; }
  .slot-archive { grid-area: archive; }
  h2 {
    margin: 0;
    height: 20px;
    line-height: 20px;
    padding: 0 6px;
    background: var(--panel-edge);
    font: 14px 'VT323', 'Courier New', monospace;
  }
  .body {
    flex: 1;
    overflow-y: auto;
  }
  .surveillance {
    position: absolute;
    top: 0;
    right: 0;
    width: 240px;
    height: 180px;
    z-index: 5;
    pointer-events: none;
  }
</style>
