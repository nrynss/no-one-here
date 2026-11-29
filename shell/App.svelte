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
  import LandingPane from './panels/LandingPane.svelte';
  import HelpPanel from './panels/HelpPanel.svelte';
  import SurveillancePanel from './panels/SurveillancePanel.svelte';
  import ReadingBackground from './reading/ReadingBackground.svelte';
  import StatusBar from './StatusBar.svelte';
  import { Bridge, type UiPort } from './app/bridge.js';
  import { TurnLock } from './app/turn-lock.js';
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
  import { canStartMic, MIC_BLOCKED_TEXT, MIC_FAILED_TEXT, TALKING_NOTICE, type Contact as PaneContact, type Message, type MicState } from './panels/comms/types.js';
  import { hintFor, YOUR_TURN_MS } from './app/hint.js';
  import type { EmailItem, FaxItem } from './panels/inbox/types.js';

  // Props are for tests and for a deploy that has accounts. The defaults are the real game.
  let {
    engineFactory,
    seed,
    fadeMs = 1500,
    yourTurnMs = YOUR_TURN_MS,
    sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms)),
    account = false,
    reload = () => location.reload(),
    onarchive,
    onhelp,
    onbridge,
  }: {
    engineFactory?: EngineFactory;
    seed?: number;
    fadeMs?: number;
    /** How long a quiet comms box waits before the strip says "your turn". Tests shorten it. */
    yourTurnMs?: number;
    sleep?: (ms: number) => Promise<void>;
    account?: boolean;
    reload?: () => void;
    onarchive?: () => void;
    onhelp?: () => void;
    /** Test hook: hands out the bridge so e2e can open busy windows. Nothing in the game uses it. */
    onbridge?: (b: Bridge) => void;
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

  // A new case opens on the landing page. A save, or a closed case, goes straight on: those players have seen it.
  let entered = $state(start.kind !== 'new');
  let installed = $state(resumed);
  let progress = $state(0);
  let model = $state('');
  let ready = $state(false);
  let readingGone = $state(longNight);
  let beat1Done = $state(start.state.currentBeat >= 2);
  // What the mic is doing, apart from the turn lock. The shown state adds listening/paused on top of 'on'.
  let micBase = $state<'off' | 'starting' | 'on' | 'denied' | 'error'>('off');
  let activeHandle = $state(graph.contacts[0]!.handle);
  let signals = $state<Signals | null>(null); // session only; read once, never sent
  let emails = $state<EmailItem[]>([]);
  let faxes = $state<FaxItem[]>([]);
  let archiveReq = $state<{ id: number; url: string; announce?: boolean } | null>(null);
  let digits = $state<(string | null)[]>(dialDigits(graph, core.state.unlockedFragments));
  let cameraOpen = $state(false);
  let helpOpen = $state(false);
  let locked = $state(false); // the turn lock: a contact is typing or speaking
  let activeSpeaker = $state('');
  let mailWaiting = $state(false); // a NEW MAIL line stays until the player looks at the INBOX
  let faxWaiting = $state(false);
  let yourTurn = $state(false);
  let playerTick = $state(0); // bumps on every line the player sends or speaks
  let mailRequest = $state<{ n: number; id: string } | null>(null);
  const groupsFilled = $derived([0, 1, 2].filter((g) => digits.slice(g * 3, g * 3 + 3).every((d) => d !== null)).length);
  const micState = $derived<MicState>(micBase !== 'on' ? micBase : locked ? 'paused' : readingGone ? 'listening' : 'idle');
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
    notify(text: string): void;
    clearNotice(text: string): void;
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
    if (f.medium === 'email') {
      const m = emailFor(f);
      emails.push(m);
      if (ask) newMail(m.id);
    } else if (f.medium === 'fax') {
      faxes.push(faxFor(f, graph.seed));
      if (ask) {
        faxWaiting = true;
        pane().notify('✉ NEW FAX — open the FAX tab');
      }
    }
    else if (f.medium === 'archive') archiveReq = { id: (archiveReq?.id ?? 0) + 1, url: archiveUrlFor(f, graph.seed), announce: true };
    if (f.id === 'F1')
      void sitePointerMail(graph.seed).then((m) => {
        if (!m) return;
        emails.push(m);
        if (ask) newMail(m.id); // a save restore stays silent
      });
    // F2 is a voicemail. The transcript is always in the inbox; the sound plays only when it first arrives.
    const vm = voicemailFor(graph.seed, f);
    if (vm) {
      emails.push(VOICEMAIL_EMAIL);
      if (ask) {
        // The box stays shut while the recording plays. Releasing twice is safe (end of play, or no play at all).
        const release = bridge.hold(graph.contacts[0]!.handle);
        void playVoicemail(vm, { ctx: unlockAudio(), onEnd: release }).then((played) => played || release());
        newMail(VOICEMAIL_EMAIL.id);
      }
    }
    digits = dialDigits(graph, core.state.unlockedFragments);
    // Beat 7: the camera is asked for when the code is whole, before the dial.
    if (ask && allDigits(digits) && !cameraOpen) cameraOpen = true;
  }

  /** A message just arrived: open it in the INBOX and say so in the comms pane. */
  function newMail(id: string): void {
    mailRequest = { n: (mailRequest?.n ?? 0) + 1, id };
    mailWaiting = true; // CommsPane shows the line until the player looks at the INBOX
  }

  const ui: UiPort = {
    showTyping: (h) => (select(h), pane().showTyping(h)),
    hideTyping: (h) => pane().hideTyping(h),
    appendToken: (h, t) => pane().appendToken(h, t),
    endMessage: (h) => pane().endMessage(h),
    addMessage: (m) => (m.fromPlayer || (ensureContact(m.handle), select(m.handle)), pane().addMessage(m)),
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
  let tts: { speak(v: string, t: AsyncIterable<string>): Promise<void>; speakLine?(v: string, t: string): Promise<void> } = silent;

  const lock = new TurnLock();
  let wasBusy = false;
  lock.onChange((busy, handle) => {
    locked = busy;
    activeSpeaker = busy ? (handle ?? '') : ''; // follows the newest hold, so it is the real talker
    if (busy === wasBusy) return; // only the talker changed: leave the microphone alone
    wasBusy = busy;
    // The microphone is shut while a contact talks, and opened again on every idle.
    if (busy) engines?.stt.pause?.();
    else engines?.stt.resume?.();
  });

  const bridge = new Bridge({
    lock,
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

  onbridge?.(bridge);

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
    if (lock.busy) {
      // A line heard while a contact talks is dropped, like a typed one. It counts as an attempt, and the player is told.
      bridge.onAttempt(activeSpeaker);
      pane().notify(TALKING_NOTICE);
      return;
    }
    playerTick++;
    ui.addMessage({ handle: 'YOU', time: timeLabel(new Date()), text, fromPlayer: true });
    select(activeHandle);
    void bridge.onPlayerInput(text);
  }

  async function enableMic(): Promise<void> {
    if (!engines || !canStartMic(micState)) return;
    micBase = 'starting'; // plain text at once: the voice files can take a while to load
    try {
      await engines.stt.enable();
      micBase = 'on';
      pane().clearNotice(MIC_FAILED_TEXT);
      if (lock.busy) engines.stt.pause?.(); // opened mid-line: it stays shut until the line ends
    } catch (e) {
      const denied = (e as { name?: string } | null)?.name === 'NotAllowedError';
      micBase = denied ? 'denied' : 'error'; // an error can be retried; a block needs the browser setting
      pane().notify(denied ? MIC_BLOCKED_TEXT : MIC_FAILED_TEXT);
      bridge.bluff('microphone', watcher);
    }
  }

  // "your turn": the box is open, nobody is talking, and the player has been quiet for yourTurnMs.
  $effect(() => {
    void playerTick;
    yourTurn = false;
    if (locked || !readingGone || !beat1Done) return;
    const t = setTimeout(() => (yourTurn = true), yourTurnMs);
    return () => clearTimeout(t);
  });

  const hint = $derived(
    hintFor({
      ready: readingGone,
      beat1Done,
      locked,
      speaker: activeSpeaker,
      opener: graph.contacts[0]!.handle,
      mic: micState,
      mailWaiting,
      faxWaiting,
      groupsFilled,
      yourTurn,
    }),
  );

  function seeInbox(): void {
    mailWaiting = false;
    faxWaiting = false;
  }

  function onfaded(): void {
    readingGone = true;
    void (async () => {
      if (!beat1Done) {
        await bridge.runBeat1();
        beat1Done = true;
        void coldOpenMail(graph.seed).then((m) => {
          if (!m) return;
          emails.push(m);
          newMail(m.id);
        });
        await bridge.startBeat2();
      }
      if (locationDenied) bridge.bluff('location', watcher);
    })();
  }

  async function onanswer(): Promise<void> {
    // The voice reads the code back as words, group by group; see script.ts for why.
    ensureContact(voice.handle);
    // One hold across the whole reveal, so the box stays shut in the gaps between lines.
    const holdReveal = bridge.hold(voice.handle);
    bridge.setScareBeat(true);
    try {
      bridge.say(voice, readback(graph.relayCode));
      for (const line of REVEAL_LINES) {
        await sleep(3000);
        bridge.say(voice, line);
      }
    } finally {
      holdReveal();
      // The scare flag stays up until the last line has been voiced (the lock goes idle).
      if (!lock.busy) bridge.setScareBeat(false);
      else {
        const off = lock.onChange((busy) => {
          if (busy) return;
          off();
          bridge.setScareBeat(false);
        });
      }
    }
    // The last community thread surfaces (Beat 9), in the archive pane, from its authored file.
    const thread = revealThreadFor(graph.seed);
    if (thread) archiveReq = { id: (archiveReq?.id ?? 0) + 1, url: thread, announce: true };
    await sleep(2000);
    core.setEnding('unfinished'); // stays so unless the player closes the case
    save();
    bridge.sayCloseLine();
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
    void readSignals({ navigator: navigator as never, screen, document, matchMedia: window.matchMedia?.bind(window) }).then(
      (s) => (signals = s),
    );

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
      engines?.stt.resume?.(); // never leave the microphone paused behind us
      lock.dispose();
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
        model = `voice 0/${parts.length}`;
        // shortcut: the workers post no byte counts yet, so the bar and its text step once per worker.
        for (const p of parts)
          void p.catch(() => {}).then(() => {
            progress = ++done / parts.length;
            model = `voice ${done}/${parts.length}`;
          });
        await Promise.allSettled(parts);
      }
      model = '';
      ready = true; // a failed worker still opens the case: the fallback line covers a silent cast
    })();
    return off;
  });

  let helpButton = $state<HTMLButtonElement>();
  function closeHelp(): void {
    helpOpen = false;
    helpButton?.focus(); // back where the player was
  }

  function openArchive(): void {
    onarchive?.();
    document.querySelector<HTMLElement>('[data-slot="archive"]')?.focus();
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
  <nav class="menu" inert={!entered}>
    <span class="file">FILE
      <button type="button" onclick={() => exportJson(core.state)}>[EXPORT SAVE]</button>
      <button type="button" onclick={() => fileInput?.click()}>[IMPORT SAVE]</button>
      {#if importError}<span role="alert">{importError}</span>{/if}
    </span>
    <button type="button" class="link" disabled={!engines || !canStartMic(micState)} onclick={enableMic}>CONNECT{micState === 'off' ? ' (VOICE MODEM)' : ''}</button>
    <button type="button" class="link" onclick={openArchive}>ARCHIVE</button>
    <button type="button" class="link" bind:this={helpButton} onclick={() => ((helpOpen = !helpOpen), onhelp?.())}>HELP</button>
  </nav>
  <input class="hidden" type="file" accept="application/json,.json" bind:this={fileInput} onchange={onImport} aria-label="Import save file" />
  <div class="panels">
    {#each slots as s}
      <section class="slot slot-{s.id}" data-slot={s.id} tabindex={s.id === 'archive' ? -1 : undefined} inert={!entered}>
        <h2>{s.title}</h2>
        <div class="body" data-slot-body={s.id}>
          {#if s.id === 'comms'}
            <CommsPane
              bind:this={comms}
              {contacts}
              bind:activeHandle
              inputVisible={readingGone}
              {micState}
              onmic={engines ? enableMic : undefined}
              {mailWaiting}
              onmailseen={() => (mailWaiting = false)}
              {locked}
              {activeSpeaker}
              onattempt={() => bridge.onAttempt(activeSpeaker)}
              onsubmit={(text) => (playerTick++, void bridge.onPlayerInput(text))}
            />
          {:else if s.id === 'inbox'}
            <InboxPane {emails} {faxes} openRequest={mailRequest} onseen={seeInbox} onviewattachment={(url) => (archiveReq = { id: (archiveReq?.id ?? 0) + 1, url })} />
          {:else if s.id === 'dialer'}
            <DialerPane {digits} offline={!ready} {groupsFilled} {onanswer} />
          {:else}
            <ArchivePane request={archiveReq} />
          {/if}
        </div>
      </section>
    {/each}
    <!-- Bottom of the dialer column: the camera feed (Beat 7) and, after the reveal, the close button. -->
    <div class="dock" data-slot="surveillance" inert={!entered}>
      <div class="surveillance">
        <SurveillancePanel
          open={cameraOpen}
          onerror={() => {
            ensureContact(voice.handle);
            bridge.bluff('camera', voice); // both answers go on to the dial
          }}
        />
      </div>
      {#if showClose}
        <button type="button" class="close-case" onclick={closeTheCase}>[ close the case ]</button>
      {/if}
    </div>
    {#if installed && !readingGone}
      <div class="reading-layer"><ReadingBackground {ready} {fadeMs} {onfaded} /></div>
    {/if}
    {#if !entered}
      <LandingPane onstart={() => (entered = true)} />
    {:else if !installed}
      <InstallerPane onevent={onInstaller} />
    {/if}
  </div>
  {#if helpOpen}<HelpPanel onclose={closeHelp} />{/if}
  <StatusBar {progress} {model} {ready} {sessionStart} {hint} />
  {#if ending !== 'none'}
    <div class="ending" data-ending={ending} aria-live="polite">
      {#if ending === 'dimming'}<pre class="body">{ESCAPE.body}</pre>{/if}
      {#if ending === 'held'}<p>{ESCAPE.held}</p>{/if}
    </div>
  {/if}
</main>

<style>
  /* Fluid frame: fills the viewport minus a gutter, never wider than 96rem. No transform centring,
     so edges stay on whole pixels. Rows: title 1.5 + menu 1.25 + panels 1fr + status --row-h. */
  .client {
    position: fixed;
    inset: var(--gutter);
    max-width: 96rem;
    margin: 0 auto;
    display: flex;
    flex-direction: column;
    background: var(--panel-bg);
    border: var(--bevel-w) solid var(--bevel-hi);
    border-right-color: var(--bevel-lo);
    border-bottom-color: var(--bevel-lo);
    font-family: 'Courier New', Courier, monospace;
  }
  .title {
    height: 1.5rem;
    line-height: 1.5rem;
    padding: 0 var(--s2);
    background: var(--panel-edge);
    font-family: 'VT323', 'Courier New', monospace;
    font-size: 1.5rem;
    letter-spacing: 0.05em;
  }
  .menu {
    display: flex;
    gap: var(--s4);
    height: 1.25rem;
    line-height: 1.25rem;
    padding: 0 var(--s2);
    font-size: 1rem;
    color: var(--text);
    border-bottom: 1px solid var(--bevel-lo);
  }
  .panels {
    position: relative;
    flex: 1;
    min-height: 0;
    display: grid;
    grid-template-columns: minmax(20rem, 1fr) minmax(24rem, 1.2fr) minmax(18rem, 0.9fr);
    grid-template-rows: minmax(0, 1fr) minmax(0, 1fr);
    grid-template-areas:
      'comms inbox dialer'
      'comms archive dialer';
  }
  /* Raised panel: the 2-colour border plus a second line drawn as an outline (no box-shadow). */
  .slot {
    display: flex;
    flex-direction: column;
    min-width: 0;
    min-height: 0;
    border: var(--bevel-w) solid var(--bevel-lo);
    border-right-color: var(--bevel-hi);
    border-bottom-color: var(--bevel-hi);
    outline: var(--bevel-w) solid var(--panel-edge);
    outline-offset: calc(-2 * var(--bevel-w));
    background: var(--panel-bg);
  }
  .slot-comms { grid-area: comms; }
  .slot-inbox { grid-area: inbox; }
  .slot-dialer { grid-area: dialer; }
  .slot-archive { grid-area: archive; }
  h2 {
    margin: 0;
    height: 1.5rem;
    line-height: 1.5rem;
    padding: 0 var(--s2);
    background: var(--panel-edge);
    color: var(--text);
    font: 1.25rem/1.5rem 'VT323', 'Courier New', monospace;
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
  .menu button:hover:not(:disabled) { color: var(--text); }
  .menu button:disabled { cursor: default; }
  .reading-layer {
    position: absolute;
    inset: 0;
    z-index: 4;
    background: var(--panel-bg);
  }
  /* Bottom of column 3. The dialer lays out above this; --cam-h is reserved for the camera. */
  .dock {
    grid-area: dialer;
    align-self: end;
    z-index: 5;
    display: flex;
    flex-direction: column;
    gap: var(--s2);
    padding: var(--s2);
    pointer-events: none;
  }
  .dock > * { pointer-events: auto; }
  .surveillance {
    height: var(--cam-h);
    pointer-events: none;
  }
  .surveillance:not(:has(.cam:not([hidden]))) { display: none; }
  .close-case {
    position: static;
    padding: var(--s1) var(--s3);
    font: 1.25rem 'VT323', 'Courier New', monospace;
    color: var(--text);
    background: var(--panel-edge);
    border: var(--bevel-w) solid var(--bevel-hi);
    border-right-color: var(--bevel-lo);
    border-bottom-color: var(--bevel-lo);
    cursor: pointer;
  }
  .close-case:active { border-color: var(--bevel-lo) var(--bevel-hi) var(--bevel-hi) var(--bevel-lo); }
  /* The ending is a cut: black in one frame, no fade. */
  .ending {
    position: fixed;
    inset: 0;
    z-index: 100;
    display: flex;
    align-items: center;
    justify-content: center;
    background: var(--bg);
    color: var(--text);
    font: 1.5rem 'VT323', 'Courier New', monospace;
  }
  .ending pre { margin: 0; font: inherit; text-align: center; white-space: pre-wrap; }
  .ending[data-ending='silence'] { color: transparent; }
</style>
