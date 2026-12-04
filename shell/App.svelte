<script lang="ts">
  import { onMount } from 'svelte';
  import { GameCore } from '../core/contracts/index.js';
  import { exportJson, importJson, loadGuest, nextCaseUnlocked, readDone } from '../core/save/storage.js';
  import type { Fragment } from '../core/case/types.js';
  import type { CastEngine } from '../cast/harness.js';
  import { ModemSoundscape, unlockAudio } from './audio/ModemSoundscape.js';
  import { DeskRing } from './audio/desk-ring.js';
  import ArchivePane from './panels/ArchivePane.svelte';
  import CommsPane from './panels/CommsPane.svelte';
  import DialerPane from './panels/DialerPane.svelte';
  import InboxPane from './panels/InboxPane.svelte';
  import InstallerPane from './panels/InstallerPane.svelte';
  import LandingPane from './panels/LandingPane.svelte';
  import HelpPanel from './panels/HelpPanel.svelte';
  import SurveillancePanel from './panels/SurveillancePanel.svelte';
  import ReadingBackground from './reading/ReadingBackground.svelte';
  import { NIGHT_DESK_DOSSIER } from './reading/dossier-night-desk.js';
  import StatusBar from './StatusBar.svelte';
  import { Bridge, type UiPort } from './app/bridge.js';
  import type { ChatAction, Cue, DeliverOptions, OpenRequest } from './app/guided-types.js';
  import { TurnLock } from './app/turn-lock.js';
  import { cardBundle, cardFor } from './app/cards.js';
  import { endingsFor } from './app/endings.js';
  import { revealThreadFor } from './app/artefacts.js';
  import { coldOpenMail, seat2Mail, sitePointerMail } from './app/artefact-mail.js';
  import { DENYLIST } from './app/denylist.js';
  import type { Engines, EngineFactory } from './app/engines.js';
  import { chooseStart, closeCase, persist, startCase, startSeed } from './app/session.js';
  import { isDialCommand } from '../core/guided/dial-command.js';
  import { allDigits, COLD_OPEN_EMAIL, confirmLineOf, cueOf, emailFor, faxFor, mediumOf, readback, revealLinesFor } from './app/script.js';
  import { headerHop, readSignals, type Signals } from './app/signals.js';
  import { playVoicemail, voicemailEmailFor, voicemailFor, voicemailWhoFor } from './app/voicemail.js';
  import { canStartMic, DESK_ON_SHIFT, DESK_STATUS, MIC_BLOCKED_TEXT, MIC_FAILED_TEXT, TALKING_NOTICE, type Contact as PaneContact, type Message, type MicState } from './panels/comms/types.js';
  import { closeHint, closeLabel, DIAL_HINT, hintFor, NO_LEAD_HINT, YOUR_TURN_MS } from './app/hint.js';
  import type { EmailItem, FaxItem } from './panels/inbox/types.js';

  // Props are for tests and for a deploy that has accounts. The defaults are the real game.
  let {
    engineFactory,
    seed,
    caseId: caseProp,
    fadeMs = 1500,
    yourTurnMs = YOUR_TURN_MS,
    sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms)),
    account = false,
    reload = () => location.reload(),
    openCase = (id: string) => location.assign(`?case=${id}`),
    onarchive,
    onhelp,
    onbridge,
  }: {
    engineFactory?: EngineFactory;
    seed?: number;
    /** 'night-desk' starts episode 2 (also `?case=night-desk` or `?case=2`). Wakefield otherwise. */
    caseId?: string;
    fadeMs?: number;
    /** How long a quiet comms box waits before the strip says "your turn". Tests shorten it. */
    yourTurnMs?: number;
    sleep?: (ms: number) => Promise<void>;
    account?: boolean;
    reload?: () => void;
    /** NEXT CASE: opens the page for another case. Tests replace it. */
    openCase?: (caseId: string) => void;
    onarchive?: () => void;
    onhelp?: () => void;
    /** Test hook: hands out the bridge so e2e can open busy windows. Nothing in the game uses it. */
    onbridge?: (b: Bridge) => void;
  } = $props();

  // Presentational state only (Svelte runes). Game state lives in GameCore.
  // The URL picks the case only when no prop is given; an unknown prop is Wakefield.
  const wantCase = caseProp === undefined ? startCase(location.search) : caseProp === 'night-desk' ? 'night-desk' : 'wakefield';
  const start = chooseStart(seed ?? startSeed(location.search), wantCase);
  const graph = start.graph;
  const caseId = graph.caseId ?? 'wakefield';
  const desk = caseId === 'night-desk';
  const endings = endingsFor(caseId);
  // The one line where the two cases touch: after the desk's Escape, only for a player who finished Wakefield.
  const anotherDesk = desk && readDone(localStorage).includes('wakefield');
  // NEXT CASE is offered once Wakefield is done and the desk is not.
  const nextCase = !desk && nextCaseUnlocked(localStorage) && !readDone(localStorage).includes('night-desk');
  const core = new GameCore(graph, start.state, undefined, DENYLIST);
  const resumed = start.kind !== 'new';
  const longNight = start.kind === 'long-night';
  // Once the case is closed, or a session is only a replay of the closed one, nothing may write the save back.
  let saveEnabled = start.kind !== 'long-night';
  // No save is written until the player has pressed START: a tab closed on the landing page leaves nothing behind.
  const save = (): boolean => (saveEnabled && entered ? persist(core.state) : true);

  // Only a closed case (Long Night) goes straight on. A new case and a resumed save both open on the landing page,
  // and nothing (no save, no model worker, no download) starts until START. Episode 2 over an open Wakefield save also shows the one-line notice.
  let entered = $state(start.kind === 'long-night');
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
  // The dialer shows FOUND groups only: delivery alone never fills a slot (core.dialDigits reads the found ids).
  let digits = $state<(string | null)[]>(core.dialDigits());
  let cameraOpen = $state(false);
  let helpOpen = $state(false);
  let locked = $state(false); // the turn lock: a contact is typing, or a line is not shown yet
  let voicing = $state(false); // a voice plays on after its text is complete: the box is open, the mic is shut
  let activeSpeaker = $state('');
  // One cue: "go and open this". It clears when the item is opened from any pane (a chip, a tab, a link), or when its lead is found.
  let cue = $state<Cue | null>(null);
  // What the NEW MAIL line points at: it says what arrived, and a click opens that item (the FAX tab for a fax).
  let mailTarget = $state<{ kind: 'mail' | 'fax'; id: string; text: string } | null>(null);
  let mailNew = $state(false); // CommsPane's NEW MAIL line: stays until the player looks at the INBOX (apart from the strip cue)
  let hintLine = $state(''); // the text of the last [ NEED A HINT? ]; cleared when its lead is found
  let dialerNote = $state(''); // the dialer's one-line confirmation of the last group; empty after a restore
  let dialing = $state(false); // DIAL answered: the voice's lines are coming
  let yourTurn = $state(false);
  let playerTick = $state(0); // bumps on every line the player sends or speaks
  let inboxRequest = $state<{ n: number; id: string; kind: OpenRequest['kind'] } | null>(null);
  const groupsFilled = $derived(Array.from({ length: digits.length / 3 }, (_, g) => g).filter((g) => digits.slice(g * 3, g * 3 + 3).every((d) => d !== null)).length);
  const micState = $derived<MicState>(micBase !== 'on' ? micBase : locked || voicing ? 'paused' : readingGone ? 'listening' : 'idle');
  let showClose = $state(start.state.endingReached === 'unfinished'); // the reveal already happened
  let leadKind = $state<Cue['kind'] | null>(null); // the open lead (delivered, not found): what the strip says after its cue is gone
  let ending = $state<'none' | 'dimming' | 'held' | 'silence'>('none');
  let comms = $state<unknown>();
  // The desk's lowtide is not in the list until its blip (spec section 15, beat 1), unless the save has it online.
  let contacts = $state<PaneContact[]>(
    graph.contacts
      .filter((c) => c.id !== 'voice' && !(desk && c.id === 'gone' && !core.state.contactStates[c.id]?.online))
      .map((c) => ({ handle: c.handle, ...presence(core.state.contactStates[c.id]) })),
  );
  // shortcut: session starts at mount; the Beat 1 start is the first moment the player sees the clock run.
  const sessionStart = Date.now();
  // Night Desk final act (spec section 7). The shell only shows what the bridge's protocol events say.
  let deskStatus = $state(desk ? DESK_STATUS : '');
  let ringIncoming = $state(false); // FA6: INCOMING and [ ANSWER ] in the dialer
  let dialerKey = $state(0); // bumped on a desk DIAL press: the pane starts again at the slots, not at the modem log
  const blipOnly = new Set<string>(); // handles shown only by a presence blip: they leave the list when the blip ends
  const modem = new ModemSoundscape();
  // Wakefield's DIAL: the modem handshake, then one soft ring per ring-back. The Night Desk keeps its own (DeskRing in the bridge).
  // Both are synthesised, start on the DIAL press (a gesture) and stop on their own, so nothing sounds between lines.
  const dialRing = new DeskRing(() => unlockAudio());
  function playDial(cue: 'handshake' | 'ring'): void {
    try {
      if (cue === 'handshake') {
        modem.stop();
        modem.play();
      } else dialRing.play(1);
    } catch {
      // shortcut: no audio here (blocked or missing); the text log and the DIAL flow carry the beat
    }
  }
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
  /**
   * An incoming line or typing cue never moves the recipient. The To: line changes only when the player picks a contact,
   * when nothing is selected yet, or when the selected contact is gone (offline or not in the list).
   */
  function selectIfNeeded(handle: string): void {
    const cur = contacts.find((c) => c.handle === activeHandle);
    if (!activeHandle || !cur || !cur.online) select(handle);
  }
  function ensureContact(handle: string): void {
    blipOnly.delete(handle); // a contact that speaks stays in the list
    if (!contacts.some((c) => c.handle === handle)) contacts.push({ handle, online: true });
  }

  // The voicemail is the open message until the player has reported it: a later mail must not replace it.
  let voicemailPinned = false;

  function place(f: Fragment, ask = true): void {
    const m = mediumOf(graph, f);
    if (m === 'fax') {
      const fax = faxFor(f, graph.seed, graph.caseId);
      faxes.push(fax); // the chip "Open fax" and the strip cue take the player to it
      if (ask) {
        mailNew = true;
        mailTarget = { kind: 'fax', id: fax.id, text: 'NEW FAX — click to open it' };
      }
    } else if (m === 'archive') {
      // Nothing opens on its own: delivered is not found. The chip "Open archive" (or the player) navigates.
    } else if (m === 'mail') {
      // email, and a chat or dialer fragment on a random seed (no sound or log of its own): a mail in the INBOX
      if (desk && f.id === 'F4') {
        // The header hop carries the player's own local time and zone (read in this tab, never sent), signed seat-2.
        void seat2Mail(headerHop(signals ?? {})).then((mail) => {
          const m = mail ?? emailFor(f);
          emails.push(m);
          if (ask) newMail(m.id, true, true);
        });
        return;
      }
      const mail = emailFor(f);
      emails.push(mail);
      if (ask) newMail(mail.id, true, true);
    } else {
      // F2 is a voicemail. The transcript is always in the inbox and opens at once; the sound plays only when it first arrives.
      // Nothing holds the box: the voice keeps only the mic shut, and a failed sound changes nothing.
      emails.push(voicemailEmailFor(caseId));
      if (ask) {
        voicemailPinned = true;
        const vm = voicemailFor(graph.seed, f, graph.caseId)!;
        engines?.stt.pause?.();
        const done = (): void => {
          if (!lock.busy && !lock.voicing) engines?.stt.resume?.();
        };
        void playVoicemail(vm, { ctx: unlockAudio(), onEnd: done }).then((played) => played || done());
        newMail(voicemailEmailFor(caseId).id, true, true);
      }
    }
    // The dialer is NOT filled here. A group fills when the player reports it (acknowledge).
  }

  // Arrivals that open themselves. Their own open must not clear the cue (a cold-open mail the player has not looked at).
  const selfOpened = new Set<string>();
  const bannerSkip = new Set<string>(); // mail ids that opened on arrival: the NEW MAIL line stays until the player looks

  /**
   * A message just arrived: open it in the INBOX. `steal` false leaves the open message alone.
   * `lead` is a lead's own item: its cue comes from deliver(). Any other mail gets a plain "new mail" cue.
   */
  function newMail(id: string, steal = true, lead = false): void {
    if (steal && !(voicemailPinned && id !== voicemailEmailFor(caseId).id)) {
      if (!lead) selfOpened.add(`mail:${id}`);
      inboxRequest = { n: (inboxRequest?.n ?? 0) + 1, id, kind: 'mail' };
      bannerSkip.add(id); // its own arrival open must not count as the player reaching it
    }
    mailNew = true;
    mailTarget = { kind: 'mail', id, text: id === voicemailEmailFor(caseId).id ? 'NEW VOICEMAIL — click to open it' : 'NEW MAIL — click to open it' };
    if (!lead && !cue?.lead) cue = { lead: '', kind: 'mail', itemId: id, text: 'new mail — open INBOX' };
  }

  /** An item was opened (a chip, a tab, a link, an arrival). It ends the cue that pointed at it. */
  function opened(kind: 'mail' | 'fax' | 'archive', id: string): void {
    const key = `${kind}:${id}`;
    if (selfOpened.delete(key)) return;
    const arrival = kind === 'mail' && bannerSkip.delete(id);
    if (!arrival && mailTarget && mailTarget.kind === kind && mailTarget.id === id) (mailNew = false), (mailTarget = null);
    if (cue && cue.itemId === id && (cue.kind === kind || (kind === 'mail' && cue.kind === 'voicemail'))) cue = null;
  }

  /** torch042 points at the site once the voicemail (F2) is reported, not when the fax lands. `ask` false (a restore) stays silent. */
  function sitePointer(ask: boolean): void {
    void sitePointerMail(graph.seed, undefined, graph.caseId).then((m) => {
      if (!m || emails.some((e) => e.id === m.id)) return;
      emails.push(m);
      if (ask) newMail(m.id);
    });
  }

  /** The open lead's cue, built from the core: used on restore and after a finding. */
  function leadCue(): Cue | null {
    const lead = core.currentLead();
    return lead ? cueOf(graph, lead) : null;
  }

  /** A finding was accepted (reported, or the floor): its group fills now, once. */
  function acknowledge(leadId: string): void {
    digits = core.dialDigits();
    const earned = graph.fragments.find((f) => f.id === leadId);
    if (earned) dialerNote = confirmLineOf(graph, earned);
    hintLine = '';
    if (cue?.lead === leadId) cue = null;
    leadKind = leadCue()?.kind ?? null;
    if (leadId === 'F2') {
      voicemailPinned = false;
      sitePointer(true);
    }
    if (!desk && allDigits(digits) && !cameraOpen) cameraOpen = true; // Beat 7: the third finding opens the camera, before the dial
  }

  /** The contact's line gets an "Open ..." chip. Pressing it opens the item in one step (see openAction). */
  function offerOpen(handle: string, a: ChatAction): void {
    pane().offerAction(handle, a);
  }

  /** A chip was pressed: fax opens on the FAX tab, mail in the INBOX, the archive page in the ARCHIVE. */
  function openAction(a: ChatAction): void {
    if (a.kind === 'archive') {
      archiveReq = { id: (archiveReq?.id ?? 0) + 1, url: a.id, announce: true };
      document.querySelector<HTMLElement>('[data-slot="archive"]')?.focus();
    } else inboxRequest = { n: (inboxRequest?.n ?? 0) + 1, id: a.id, kind: a.kind };
  }

  /** [ NEED A HINT? ]: the next rung for the open lead, shown as a system line. The core never puts a digit in it. */
  function onhint(): void {
    // Nothing left to find: the hint says what the strip says (the dial, or the close), never "go and chat".
    hintLine = core.hint()?.text ?? (showClose ? closeHint(closeLabel(desk)) : groupsFilled >= digits.length / 3 ? DIAL_HINT : NO_LEAD_HINT);
    save();
  }

  const ui: UiPort = {
    showTyping: (h) => (selectIfNeeded(h), pane().showTyping(h)),
    hideTyping: (h) => pane().hideTyping(h),
    appendToken: (h, t) => pane().appendToken(h, t),
    endMessage: (h) => pane().endMessage(h),
    addMessage: (m) => {
      if (!m.fromPlayer) {
        ensureContact(m.handle);
        selectIfNeeded(m.handle);
        if (dialing) pane().hideTyping(m.handle); // the dial's typing cue ends with its first line
      }
      pane().addMessage(m);
    },
    setPresence: (handle, online, lastSeen) => {
      const c = contacts.find((x) => x.handle === handle);
      if (!c) {
        // A name that was never in the list shows for the blip only: in one frame, and out again in one frame.
        if (online) {
          contacts.push({ handle, online: true });
          blipOnly.add(handle);
        }
        return;
      }
      if (!online && blipOnly.delete(handle)) {
        contacts = contacts.filter((x) => x.handle !== handle);
        return;
      }
      c.online = online;
      c.lastSeen = lastSeen;
    },
    deliver: (f, opts?: DeliverOptions) => {
      place(f);
      cue = opts?.cue ?? cueOf(graph, f);
      leadKind = cue.kind;
    },
    acknowledge: (leadId) => acknowledge(leadId),
    dialReady: () => {
      if (!desk && !cameraOpen) cameraOpen = true; // the desk asks for the camera itself, at FA5 (requestDesk)
    },
    offerOpen,
    deliverColdOpen: () => emails.push(COLD_OPEN_EMAIL),
    notify: (text) => pane().notify(text),
    // ---- Night Desk final act. The bridge never calls these in Wakefield. ----
    desk: (e) => {
      // FA8: the last ring rings out unanswered. INCOMING shows, with no [ ANSWER ].
      if (e.type === 'ring-back' && e.phase === 'missed') deskStatus = INCOMING;
    },
    deskStatus: (text) => (deskStatus = text),
    requestDesk: () => {
      // The camera question is asked here, then the panel opens on the answer. Both answers go on to the dial.
      const md = navigator.mediaDevices;
      if (!md?.getUserMedia) return bridge.cameraResult(false);
      md.getUserMedia({ video: true })
        .then((s) => {
          s.getTracks().forEach((t) => t.stop()); // a probe only: the panel opens its own feed
          cameraOpen = true;
          bridge.cameraResult(true);
        })
        .catch(() => bridge.cameraResult(false));
    },
    ringBack: {
      incoming: () => {
        deskStatus = INCOMING;
        ringIncoming = true;
      },
      stopIncoming: () => {
        ringIncoming = false;
        if (deskStatus === INCOMING) deskStatus = DESK_ON_SHIFT;
      },
    },
    openRevealThread: () => {
      const thread = revealThreadFor(graph.seed, graph.caseId);
      if (thread) archiveReq = { id: (archiveReq?.id ?? 0) + 1, url: thread, announce: true };
    },
    offerClose: () => {
      core.setEnding('unfinished'); // stays so unless the player closes the desk
      save();
      showClose = true;
    },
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
  const INCOMING = 'INCOMING';
  /** Shown after the desk's held line, only when thehum:done holds wakefield. Text only: nothing speaks it. */
  const ANOTHER_DESK = 'there is another desk.';
  const silent = { speak: async () => {} };
  let cast: CastEngine = offlineCast;
  let tts: { speak(v: string, t: AsyncIterable<string>): Promise<void>; speakLine?(v: string, t: string): Promise<void> } = silent;

  const lock = new TurnLock();
  let micShut = false;
  // The microphone is shut while a contact types or its voice plays, and opened again on every idle.
  const syncMic = (): void => {
    const shut = lock.busy || lock.voicing;
    if (shut === micShut) return;
    micShut = shut;
    if (shut) engines?.stt.pause?.();
    else engines?.stt.resume?.();
  };
  lock.onChange((busy, handle) => {
    locked = busy;
    activeSpeaker = busy ? (handle ?? '') : ''; // follows the newest hold, so it is the real talker
    syncMic();
  });
  lock.onVoice((v) => {
    voicing = v;
    syncMic();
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
    loadCard: async (c) => cardFor(c, cardBundle(graph.caseId)),
    ring: new DeskRing(() => unlockAudio()),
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
    if (lock.busy || lock.voicing) {
      // A line heard while a contact talks is dropped, like a typed one. It counts as an attempt, and the player is told.
      bridge.onAttempt(activeSpeaker);
      pane().notify(TALKING_NOTICE);
      return;
    }
    playerTick++;
    ui.addMessage({ handle: 'YOU', time: timeLabel(new Date()), text, fromPlayer: true });
    // Spoken "dial", "call", "ring", "connect" (and mishearings) press DIAL, but only when the button is ready.
    // Not ready: the line is ordinary chat, as before. The press is the button's own, so nothing else is granted.
    // The desk's DIAL words go to the bridge (dialRequested), because [ ANSWER ] is also a ready button then.
    if (!desk && allDigits(digits) && isDialCommand(text)) {
      const btn = document.querySelector<HTMLButtonElement>('button.dial.ready');
      if (btn && !btn.disabled) {
        btn.click();
        return;
      }
    }
    select(activeHandle);
    void bridge.onPlayerInput(text, activeHandle);
  }

  async function enableMic(): Promise<void> {
    if (!engines || !canStartMic(micState)) return;
    micBase = 'starting'; // plain text at once: the voice files can take a while to load
    try {
      await engines.stt.enable();
      micBase = 'on';
      pane().clearNotice(MIC_FAILED_TEXT);
      if (lock.busy || lock.voicing) engines.stt.pause?.(); // opened mid-line: it stays shut until the line ends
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
      cue: cue?.text ?? '',
      leadKind,
      to: activeHandle,
      groupsFilled,
      groupsTotal: digits.length / 3,
      closeReady: showClose,
      closeLabel: closeLabel(desk),
      yourTurn,
    }),
  );

  /** The NEW MAIL line was clicked: open the item it names (the FAX tab for a fax), then it is seen. */
  function openMailTarget(): void {
    if (mailTarget) inboxRequest = { n: (inboxRequest?.n ?? 0) + 1, id: mailTarget.id, kind: mailTarget.kind };
    seeInbox();
  }

  /** The player looked at the INBOX: a plain "new mail" cue is done. A lead's cue waits for its own item to open. */
  function seeInbox(): void {
    mailNew = false;
    mailTarget = null;
    if (cue && !cue.lead) cue = null;
  }

  function onfaded(): void {
    readingGone = true;
    void (async () => {
      if (!beat1Done) {
        await bridge.runBeat1();
        beat1Done = true;
        void coldOpenMail(graph.seed, undefined, graph.caseId).then((m) => {
          if (!m) return;
          emails.push(m);
          newMail(m.id);
        });
      }
      if (locationDenied) bridge.bluff('location', watcher);
    })();
  }

  async function onanswer(): Promise<void> {
    // The voice reads the code back as words, group by group; see script.ts for why.
    // The line answers: the voice is the thread on screen, with its typing cue up at once. Its lines are text first,
    // so they show in COMMS with the sound off, late or failed (bridge.reveal shows each after ~1.5 s at most).
    ensureContact(voice.handle);
    select(voice.handle);
    dialing = true;
    pane().showTyping(voice.handle);
    try {
      await bridge.reveal(voice, [readback(graph.relayCode, graph.caseId), ...revealLinesFor(graph.caseId)]);
    } finally {
      pane().hideTyping(voice.handle);
    }
    // Only after the last line is shown: the last community thread surfaces (Beat 9). The archive resets to the
    // rendered view for a request, so the player sees the thread even if they were reading page source.
    const thread = revealThreadFor(graph.seed);
    if (thread) archiveReq = { id: (archiveReq?.id ?? 0) + 1, url: thread, announce: true };
    await sleep(2000);
    core.setEnding('unfinished'); // stays so unless the player closes the case
    save();
    bridge.sayCloseLine();
    showClose = true;
  }

  /** The desk's DIAL press: the bridge decides (silence, camera step, or the ring-back). The pane never runs its modem log. */
  function onDeskDial(): void {
    bridge.dialRequested();
    dialerKey++; // the pane starts again at the slots (or shows INCOMING); nothing else plays
  }

  async function closeTheCase(): Promise<void> {
    saveEnabled = false; // before anything else: no unload or tab-hide may write the save back
    bridge.stopRing();
    dialRing.stop();
    showClose = false;
    cameraOpen = false; // the feed cuts before the screen dims
    core.setEnding('escape');
    await closeCase(graph.seed, { account, caseId });
    ending = 'dimming';
    await sleep(2000); // dim to black
    ending = 'held';
    modem.stop();
    await sleep(4000); // one line holds
    ending = 'silence';
    engines?.dispose();
  }

  /** NEXT CASE: opens episode 2 on its own page. Refused (false) while any save is open, so the landing page stays usable. */
  function onnextcase(): boolean {
    if (loadGuest()) return false;
    saveEnabled = false; // this page's own new Wakefield state must not become an open save on unload
    openCase('night-desk');
    return true;
  }

  let importError = $state('');
  let pendingImport = $state.raw<Awaited<ReturnType<typeof importJson>> | null>(null);
  let fileInput = $state<HTMLInputElement>();
  async function onImport(): Promise<void> {
    const f = fileInput?.files?.[0];
    if (!f) return;
    try {
      pendingImport = null; // a file that fails to load must not leave an earlier one waiting
      pendingImport = await importJson(f); // nothing is replaced until the player says yes
      importError = '';
    } catch {
      importError = 'not a save file';
    }
    if (fileInput) fileInput.value = ''; // the same file can be picked again
  }
  function confirmImport(): void {
    const st = pendingImport;
    pendingImport = null;
    if (!st) return;
    saveEnabled = false; // the outgoing session must not overwrite the import on unload
    if (!persist(st)) {
      saveEnabled = true;
      importError = 'could not store the save';
      return;
    }
    reload(); // simplest safe way to restart on the imported case
  }

  let enginesStarted = false;
  // The voice downloads start here, at START (or at once for a game that is already under way).
  function startEngines(): void {
    if (enginesStarted || longNight) return;
    enginesStarted = true;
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
        // The cast worker (the big download) posts byte counts, so the bar moves inside its third.
        // shortcut: the other two workers post none, so they add their third when they finish.
        let castFraction = 0;
        const show = (): void => {
          progress = (done + castFraction) / parts.length;
          model = `voice ${done}/${parts.length}${castFraction > 0 && castFraction < 1 ? ` ${Math.round(castFraction * 100)}%` : ''}`;
        };
        engines.cast.onProgress = (f) => {
          castFraction = f;
          show();
        };
        for (const [i, p] of parts.entries())
          void p.catch(() => {}).then(() => {
            done++;
            if (i === 0) castFraction = 0;
            show();
          });
        await Promise.allSettled(parts);
      }
      model = '';
      ready = true; // a failed worker still opens the case: the fallback line covers a silent cast
    })();
  }

  // Under the width the panels need, the message covers them: keyboard must not reach what is hidden.
  let narrow = $state(false);
  onMount(() => {
    const mq = window.matchMedia?.('(max-width: 62rem)');
    const onmq = () => (narrow = !!mq?.matches);
    onmq();
    mq?.addEventListener?.('change', onmq);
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
      mq?.removeEventListener?.('change', onmq);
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
    // The mail for a found F2 is not tied to a delivery: put it back (silently) with the rest.
    if (core.found('F2')) sitePointer(false);
    // A reload after the fourth group: the final act is not saved, so DIAL must still work (it starts at the READY dialer).
    if (desk && resumed && !longNight && allDigits(digits) && core.state.endingReached !== 'unfinished') bridge.resumeAtDial();
    // The open lead's cue comes back with it; the hint rung is rebuilt by the core from shownFacts.
    cue = leadCue();
    leadKind = cue?.kind ?? null;
    if (longNight) {
      bridge.say(voice, endings.longNight);
      return off;
    }
    if (entered) startEngines();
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
  <div class="narrow" role="alert">
    <p>THIS CLIENT NEEDS A WIDER WINDOW.</p>
    <p>Use a desktop browser, and make the window wider.</p>
  </div>
  <header class="title">THE HUM — CLIENT v2.4.1</header>
  <nav class="menu" inert={!entered || narrow}>
    <span class="file">FILE
      <button type="button" onclick={() => exportJson(core.state)}>[EXPORT SAVE]</button>
      <button type="button" onclick={() => fileInput?.click()}>[IMPORT SAVE]</button>
      {#if importError}<span role="alert">{importError}</span>{/if}
      {#if pendingImport}
        <span role="alert" class="confirm">Replace the game you are playing with this save?
          <button type="button" onclick={confirmImport}>[ YES, REPLACE ]</button>
          <button type="button" onclick={() => (pendingImport = null)}>[ NO, KEEP IT ]</button>
        </span>
      {/if}
    </span>
    <button type="button" class="link" disabled={!engines || !canStartMic(micState)} onclick={enableMic}>CONNECT{micState === 'off' ? ' (VOICE MODEM)' : ''}</button>
    {#if longNight && nextCase}<button type="button" class="link" onclick={onnextcase}>NEXT CASE</button>{/if}
    <button type="button" class="link" onclick={openArchive}>ARCHIVE</button>
    <button type="button" class="link" bind:this={helpButton} onclick={() => ((helpOpen = !helpOpen), onhelp?.())}>HELP</button>
  </nav>
  <input class="hidden" type="file" accept="application/json,.json" bind:this={fileInput} onchange={onImport} aria-label="Import save file" />
  <div class="panels" inert={narrow}>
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
              mailWaiting={mailNew}
              mailText={mailTarget?.text}
              onmailseen={openMailTarget}
              onaction={openAction}
              {onhint}
              {hintLine}
              {locked}
              {activeSpeaker}
              {deskStatus}
              onattempt={() => bridge.onAttempt(activeSpeaker)}
              onsubmit={(text: string, to?: string) => (playerTick++, void bridge.onPlayerInput(text, to ?? activeHandle))}
            />
          {:else if s.id === 'inbox'}
            <InboxPane {emails} {faxes} whoToTell={voicemailWhoFor(caseId)} openRequest={inboxRequest} onopened={opened} onseen={seeInbox} onviewattachment={(url) => (archiveReq = { id: (archiveReq?.id ?? 0) + 1, url })} />
          {:else if s.id === 'dialer'}
            {#key dialerKey}
              <DialerPane
                {digits}
                slots={digits.length}
                offline={!ready}
                closed={longNight}
                {groupsFilled}
                confirmation={dialerNote}
                {onanswer}
                incoming={ringIncoming}
                dock={cameraOpen || showClose}
                onpickup={() => bridge.answer()}
                ondial={desk ? onDeskDial : undefined}
                play={desk ? undefined : playDial}
              />
            {/key}
          {:else}
            <ArchivePane request={archiveReq} onopened={opened} />
          {/if}
        </div>
      </section>
    {/each}
    <!-- Bottom of the dialer column: the camera feed (Beat 7) and, after the reveal, the close button. -->
    <div class="dock" data-slot="surveillance" inert={!entered}>
      <div class="surveillance">
        <SurveillancePanel
          open={cameraOpen}
          label={desk ? 'DESK' : undefined}
          onerror={() => {
            ensureContact(voice.handle);
            bridge.bluff('camera', voice); // both answers go on to the dial
          }}
        />
      </div>
      {#if showClose}
        <button type="button" class="close-case" onclick={closeTheCase}>[ {closeLabel(desk)} ]</button>
      {/if}
    </div>
    {#if installed && entered && !readingGone}
      <div class="reading-layer"><ReadingBackground {ready} {fadeMs} {onfaded} dossier={desk ? NIGHT_DESK_DOSSIER : undefined} /></div>
    {/if}
    {#if !entered}
      <LandingPane {caseId} {nextCase} {onnextcase} openCaseNotice={start.kind === 'resume' && start.notice === 'wakefield-open'} resuming={start.kind === 'resume'} onstart={() => ((entered = true), startEngines())} />
    {:else if !installed}
      <InstallerPane {caseId} onevent={onInstaller} />
    {/if}
  </div>
  {#if helpOpen}<HelpPanel {caseId} onclose={closeHelp} />{/if}
  <!-- Before START nothing is loading, so the strip ("restoring case files...") must not claim it is. -->
  {#if entered}<StatusBar {progress} {model} {ready} {sessionStart} {hint} closed={longNight} />{/if}
  {#if ending !== 'none'}
    <div class="ending" data-ending={ending} aria-live="polite">
      {#if ending === 'dimming'}<pre class="body">{endings.escape.body}</pre>{/if}
      {#if ending === 'held'}<p>{endings.escape.held}</p>{#if anotherDesk}<p>{ANOTHER_DESK}</p>{/if}{/if}
      {#if ending === 'silence'}<button type="button" class="again" onclick={() => reload()}>[ BACK TO THE ARCHIVE ]</button>{/if}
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
    min-height: 1.25rem;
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
  /* Under the width the four panels need, one plain message replaces them. Cut in, no motion. */
  .narrow { display: none; }
  @media (max-width: 62rem) {
    .narrow {
      position: fixed;
      inset: 0;
      z-index: 200;
      display: flex;
      flex-direction: column;
      align-items: center;
      justify-content: center;
      padding: var(--s4);
      text-align: center;
      background: var(--bg);
      color: var(--text);
      font: 1.25rem/1.5 'VT323', 'Courier New', monospace;
    }
  }
  .menu button {
    font: inherit;
    color: inherit;
    background: none;
    border: 0;
    padding: 0;
    cursor: pointer;
  }
  .menu button:hover:not(:disabled), .menu button:focus-visible { background: var(--panel-edge); color: var(--text); }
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
  .again {
    padding: var(--s1) var(--s3);
    font: 1.25rem 'VT323', 'Courier New', monospace;
    color: var(--text);
    background: var(--bg);
    border: var(--bevel-w) solid var(--panel-edge);
    border-radius: 0;
    cursor: pointer;
  }
  .again:hover, .again:focus-visible { color: var(--text); background: var(--panel-edge); }
</style>
