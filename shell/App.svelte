<script lang="ts">
  import { onMount } from 'svelte';
  import { GameCore } from '../core/contracts/index.js';
  import { exportJson, importJson } from '../core/save/storage.js';
  import type { Fragment } from '../core/case/types.js';
  import type { CastEngine } from '../cast/harness.js';
  import { ModemSoundscape, unlockAudio } from './audio/ModemSoundscape.js';
  import ArchivePane from './panels/ArchivePane.svelte';
  import CommsPane from './panels/CommsPane.svelte';
  import DialerPane from './panels/DialerPane.svelte';
  import InboxPane from './panels/InboxPane.svelte';
  import InstallerPane from './panels/InstallerPane.svelte';
  import SurveillancePanel from './panels/SurveillancePanel.svelte';
  import ReadingBackground from './reading/ReadingBackground.svelte';
  import StatusBar from './StatusBar.svelte';
  import { Bridge, type UiPort } from './app/bridge.js';
  import { cardFor } from './app/cards.js';
  import { ESCAPE, LONG_NIGHT } from './app/endings.js';
  import { revealThreadFor } from './app/artefacts.js';
  import { coldOpenMail, sitePointerMail } from './app/artefact-mail.js';
  import { DENYLIST } from './app/denylist.js';
  import type { Engines, EngineFactory } from './app/engines.js';
  import { chooseStart, closeCase, persist, startSeed } from './app/session.js';
  import { allDigits, archiveUrlFor, COLD_OPEN_EMAIL, dialDigits, emailFor, faxFor, readback, REVEAL_LINES } from './app/script.js';
  import { readSignals, type Signals } from './app/signals.js';
  import { playVoicemail, VOICEMAIL_EMAIL, voicemailFor } from './app/voicemail.js';
  import type { Contact as PaneContact, Message, MicState } from './panels/comms/types.js';
  import type { EmailItem, FaxItem } from './panels/inbox/types.js';

  // Props are for tests and for a deploy that has accounts. The defaults are the real game.
  let {
    engineFactory,
    seed,
    fadeMs = 1500,
    sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms)),
    account = false,
    reload = () => location.reload(),
  }: {
    engineFactory?: EngineFactory;
    seed?: number;
    fadeMs?: number;
    sleep?: (ms: number) => Promise<void>;
    account?: boolean;
    reload?: () => void;
  } = $props();

  // Presentational state only (Svelte runes). Game state lives in GameCore.
  const start = chooseStart(seed ?? startSeed(location.search));
  const graph = start.graph;
  const core = new GameCore(graph, start.state, undefined, DENYLIST);
  const resumed = start.kind !== 'new';
  // Once the case is closed, or a session is only a replay of the closed one, nothing may write the save back.
  let saveEnabled = start.kind !== 'long-night';
  const save = (): boolean => (saveEnabled ? persist(core.state) : true);
  const longNight = start.kind === 'long-night';

  let installed = $state(resumed);
  let progress = $state(0);
  let model = $state('');
  let ready = $state(false);
  let readingGone = $state(longNight);
  let beat1Done = $state(start.state.currentBeat >= 2);
  let micState = $state<MicState>('off');
  let activeHandle = $state(graph.contacts[0]!.handle);
  let signals = $state<Signals | null>(null); // session only; read once, never sent
  let emails = $state<EmailItem[]>([]);
  let faxes = $state<FaxItem[]>([]);
  let archiveReq = $state<{ id: number; url: string; announce?: boolean } | null>(null);
  let digits = $state<(string | null)[]>(dialDigits(graph, core.state.unlockedFragments));
  let cameraOpen = $state(false);
  let showClose = $state(start.state.endingReached === 'unfinished'); // the reveal already happened
  let ending = $state<'none' | 'dimming' | 'held' | 'silence'>('none');
  let comms = $state<unknown>();
  let contacts = $state<PaneContact[]>(
    graph.contacts
      .filter((c) => c.id !== 'voice')
      .map((c) => ({ handle: c.handle, ...presence(core.state.contactStates[c.id]) })),
  );
  // shortcut: session starts at mount; the Beat 1 start is the first moment the player sees the clock run.
  const sessionStart = Date.now();
  const modem = new ModemSoundscape();
  let engines = $state.raw<Engines | null>(null);

  const voice = graph.contacts.find((c) => c.id === 'voice') ?? graph.contacts[0]!;
  const watcher = graph.contacts[1] ?? graph.contacts[0]!;

  function timeLabel(d: Date): string {
    return d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
  }

  function presence(s: { online: boolean; lastSeen: string | null } | undefined): { online: boolean; lastSeen?: string } {
    if (!s) return { online: false };
    if (s.online || !s.lastSeen) return { online: s.online };
    const d = new Date(s.lastSeen);
    return { online: false, lastSeen: d.getFullYear() < 2003 ? s.lastSeen.slice(0, 16).replace('T', ' ') : timeLabel(d) };
  }

  const pane = () => comms as unknown as {
    showTyping(h: string): void;
    hideTyping(h: string): void;
    appendToken(h: string, t: string): void;
    endMessage(h: string): void;
    addMessage(m: Message): void;
  };

  function select(handle: string): void {
    activeHandle = handle;
  }
  function ensureContact(handle: string): void {
    if (!contacts.some((c) => c.handle === handle)) contacts.push({ handle, online: true });
  }

  function place(f: Fragment, ask = true): void {
    if (f.medium === 'email') emails.push(emailFor(f));
    else if (f.medium === 'fax') faxes.push(faxFor(f, graph.seed));
    else if (f.medium === 'archive') archiveReq = { id: (archiveReq?.id ?? 0) + 1, url: archiveUrlFor(f, graph.seed), announce: true };
    if (f.id === 'F1') void sitePointerMail(graph.seed).then((m) => m && emails.push(m));
    // F2 is a voicemail. The transcript is always in the inbox; the sound plays only when it first arrives.
    const vm = voicemailFor(graph.seed, f);
    if (vm) {
      emails.push(VOICEMAIL_EMAIL);
      if (ask) void playVoicemail(vm, { ctx: unlockAudio() });
    }
    digits = dialDigits(graph, core.state.unlockedFragments);
    // Beat 7: the camera is asked for when the code is whole, before the dial.
    if (ask && allDigits(digits) && !cameraOpen) cameraOpen = true;
  }

  const ui: UiPort = {
    showTyping: (h) => (select(h), pane().showTyping(h)),
    hideTyping: (h) => pane().hideTyping(h),
    appendToken: (h, t) => pane().appendToken(h, t),
    endMessage: (h) => pane().endMessage(h),
    addMessage: (m) => (ensureContact(m.handle), select(m.handle), pane().addMessage(m)),
    setPresence: (handle, online, lastSeen) => {
      const c = contacts.find((x) => x.handle === handle);
      if (c) {
        c.online = online;
        c.lastSeen = lastSeen;
      }
    },
    deliver: place,
    deliverColdOpen: () => emails.push(COLD_OPEN_EMAIL),
  };

  // The bridge needs a cast engine from the start; archive mode (no workers) uses one that always fails,
  // which the bridge answers with the in-fiction fallback line.
  const offlineCast: CastEngine = {
    ready: () => Promise.reject(new Error('no cast engine')),
    async *generate() {
      throw new Error('no cast engine');
    },
    dispose() {},
  };
  const silent = { speak: async () => {} };
  let cast: CastEngine = offlineCast;
  let tts: { speak(v: string, t: AsyncIterable<string>): Promise<void> } = silent;

  const bridge = new Bridge({
    graph,
    core,
    ui,
    denylist: DENYLIST,
    get cast() {
      return cast;
    },
    get tts() {
      return tts;
    },
    loadCard: async (c) => cardFor(c),
    onSave: () => void save(),
    sleep,
  });

  function onInstaller(e: { type: 'installer-complete' }): void {
    if (e.type !== 'installer-complete') return;
    installed = true;
    modem.play(); // runs inside the keypress, so the browser allows audio
    void checkLocationBluff();
  }

  // The installer asks for location itself. If the player refused, a contact will claim to know anyway.
  let locationDenied = false;
  async function checkLocationBluff(): Promise<void> {
    try {
      const p = await navigator.permissions?.query({ name: 'geolocation' });
      locationDenied = p?.state === 'denied';
    } catch {
      locationDenied = false;
    }
  }

  function onTranscript(text: string): void {
    ui.addMessage({ handle: 'YOU', time: timeLabel(new Date()), text, fromPlayer: true });
    select(activeHandle);
    void bridge.onPlayerInput(text);
  }

  async function enableMic(): Promise<void> {
    if (!engines || micState !== 'off') return;
    try {
      await engines.stt.enable();
      micState = 'idle';
    } catch {
      bridge.bluff('microphone', watcher);
    }
  }

  function onfaded(): void {
    readingGone = true;
    void (async () => {
      if (!beat1Done) {
        await bridge.runBeat1();
        beat1Done = true;
        void coldOpenMail(graph.seed).then((m) => m && emails.push(m));
        await bridge.startBeat2();
      }
      if (locationDenied) bridge.bluff('location', watcher);
    })();
  }

  async function onanswer(): Promise<void> {
    // The voice reads the code back as words, group by group; see script.ts for why.
    ensureContact(voice.handle);
    bridge.say(voice, readback(graph.relayCode));
    for (const line of REVEAL_LINES) {
      await sleep(3000);
      bridge.say(voice, line);
    }
    // The last community thread surfaces (Beat 9), in the archive pane, from its authored file.
    const thread = revealThreadFor(graph.seed);
    if (thread) archiveReq = { id: (archiveReq?.id ?? 0) + 1, url: thread, announce: true };
    await sleep(2000);
    core.setEnding('unfinished'); // stays so unless the player closes the case
    save();
    showClose = true;
  }

  async function closeTheCase(): Promise<void> {
    saveEnabled = false; // before anything else: no unload or tab-hide may write the save back
    showClose = false;
    cameraOpen = false; // the feed cuts before the screen dims
    core.setEnding('escape');
    await closeCase(graph.seed, { account });
    ending = 'dimming';
    await sleep(2000); // dim to black
    ending = 'held';
    modem.stop();
    await sleep(4000); // one line holds
    ending = 'silence';
    engines?.dispose();
  }

  let importError = $state('');
  let fileInput = $state<HTMLInputElement>();
  async function onImport(): Promise<void> {
    const f = fileInput?.files?.[0];
    if (!f) return;
    try {
      const st = await importJson(f);
      saveEnabled = false; // the outgoing session must not overwrite the import on unload
      if (!persist(st)) {
        saveEnabled = true;
        importError = 'could not store the save';
        return;
      }
      reload(); // simplest safe way to restart on the imported case
    } catch {
      importError = 'not a save file';
    }
  }

  onMount(() => {
    void readSignals(
      { navigator: navigator as never, screen, document, matchMedia: window.matchMedia?.bind(window) },
      graph.seed,
    ).then((s) => (signals = s));

    const hide = () => document.visibilityState === 'hidden' && save();
    document.addEventListener('visibilitychange', hide);
    const closing = () => {
      if (signals) signals.closeAttempts += 1; // counted, never blocked
      save();
    };
    window.addEventListener('beforeunload', closing);

    const off = () => {
      document.removeEventListener('visibilitychange', hide);
      window.removeEventListener('beforeunload', closing);
      engines?.dispose();
    };
    // A resumed game puts every unlocked fragment back in its panel (chat text is not saved).
    for (const id of core.state.unlockedFragments) {
      const f = graph.fragments.find((x) => x.id === id);
      if (f) place(f, false);
    }
    if (longNight) {
      bridge.say(voice, LONG_NIGHT);
      return off;
    }
    void (async () => {
      const make = engineFactory ?? (typeof Worker === 'undefined' ? undefined : (await import('./app/engines.js')).createEngines);
      engines = make?.(DENYLIST, onTranscript) ?? null;
      if (engines) {
        engines.tts.setContacts(graph.contacts);
        cast = engines.cast;
        tts = engines.tts;
        let done = 0;
        const parts = [engines.cast.ready(), engines.tts.ready(), engines.stt.ready()];
        // shortcut: the workers post no byte counts yet, so the bar steps once per worker.
        for (const p of parts) void p.catch(() => {}).then(() => (progress = ++done / parts.length));
        await Promise.allSettled(parts);
      }
      model = '';
      ready = true; // a failed worker still opens the case: the fallback line covers a silent cast
    })();
    return off;
  });

  const slots = [
    { id: 'comms', title: '☎ COMMS' },
    { id: 'inbox', title: '✉ INBOX' },
    { id: 'dialer', title: '☏ DIALER' },
    { id: 'archive', title: '▤ ARCHIVE' },
  ];
</script>

<main class="client">
  <header class="title">THE HUM — CLIENT v2.4.1</header>
  <nav class="menu">
    <span class="file">FILE
      <button type="button" onclick={() => exportJson(core.state)}>[EXPORT SAVE]</button>
      <button type="button" onclick={() => fileInput?.click()}>[IMPORT SAVE]</button>
      {#if importError}<span role="alert">{importError}</span>{/if}
    </span>
    <button type="button" class="link" disabled={!engines || micState !== 'off'} onclick={enableMic}>CONNECT{micState === 'off' ? ' (VOICE MODEM)' : ''}</button>
    <span>ARCHIVE</span><span>HELP</span>
  </nav>
  <input class="hidden" type="file" accept="application/json,.json" bind:this={fileInput} onchange={onImport} aria-label="Import save file" />
  <div class="panels">
    {#each slots as s}
      <section class="slot slot-{s.id}" data-slot={s.id}>
        <h2>{s.title}</h2>
        <div class="body" data-slot-body={s.id}>
          {#if s.id === 'comms'}
            <CommsPane
              bind:this={comms}
              {contacts}
              bind:activeHandle
              inputVisible={readingGone}
              {micState}
              onsubmit={(text) => void bridge.onPlayerInput(text)}
            />
          {:else if s.id === 'inbox'}
            <InboxPane {emails} {faxes} onviewattachment={(url) => (archiveReq = { id: (archiveReq?.id ?? 0) + 1, url })} />
          {:else if s.id === 'dialer'}
            <DialerPane {digits} offline={!ready} {onanswer} />
          {:else}
            <ArchivePane request={archiveReq} />
          {/if}
        </div>
      </section>
    {/each}
    <!-- Floating overlay, top-right of the client. Appears only at the Beat 7 camera grant. -->
    <div class="surveillance" data-slot="surveillance">
      <SurveillancePanel
        open={cameraOpen}
        onerror={() => {
          ensureContact(voice.handle);
          bridge.bluff('camera', voice); // both answers go on to the dial
        }}
      />
    </div>
    {#if installed && !readingGone}
      <div class="reading-layer"><ReadingBackground {ready} {fadeMs} {onfaded} /></div>
    {/if}
    {#if showClose}
      <button type="button" class="close-case" onclick={closeTheCase}>[ close the case ]</button>
    {/if}
    {#if !installed}
      <InstallerPane onevent={onInstaller} />
    {/if}
  </div>
  <StatusBar {progress} {model} {ready} {sessionStart} />
  {#if ending !== 'none'}
    <div class="ending" data-ending={ending} aria-live="polite">
      {#if ending === 'dimming'}<pre class="body">{ESCAPE.body}</pre>{/if}
      {#if ending === 'held'}<p>{ESCAPE.held}</p>{/if}
    </div>
  {/if}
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
  .hidden { display: none; }
  .menu button {
    font: inherit;
    color: inherit;
    background: none;
    border: 0;
    padding: 0;
    cursor: pointer;
  }
  .menu button:disabled { cursor: default; }
  .reading-layer {
    position: absolute;
    inset: 0;
    z-index: 4;
    background: var(--panel-bg);
  }
  .close-case {
    position: absolute;
    left: 50%;
    bottom: 8px;
    transform: translateX(-50%);
    z-index: 6;
    padding: 4px 12px;
    font: 14px 'VT323', 'Courier New', monospace;
    color: var(--text);
    background: var(--panel-edge);
    border: 1px solid var(--bevel-hi);
    border-right-color: var(--bevel-lo);
    border-bottom-color: var(--bevel-lo);
    cursor: pointer;
  }
  .ending {
    position: fixed;
    inset: 0;
    z-index: 100;
    display: flex;
    align-items: center;
    justify-content: center;
    background: #000;
    color: var(--text);
    font: 20px 'VT323', 'Courier New', monospace;
    animation: dim 2s linear forwards;
  }
  .ending pre { margin: 0; font: inherit; text-align: center; white-space: pre-wrap; }
  .ending[data-ending='silence'] { color: transparent; }
  @keyframes dim { from { opacity: 0; } to { opacity: 1; } }
  @media (prefers-reduced-motion: reduce) {
    .ending { animation: none; }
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
