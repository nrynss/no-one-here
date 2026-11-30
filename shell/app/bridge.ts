// The game-loop bridge (design.md "Game-loop bridge"): a thin event loop between the deterministic
// GameCore and the shell. No Svelte in here, so it runs under test with a mock cast engine.
//
// Hard rules kept here:
//  - Every model token goes through the stream filter BEFORE it reaches the pane, the voice or the history.
//  - The model never unlocks progress. Only core.submit() unlocks, and it reads PLAYER text only.
//  - Nothing here sends player data anywhere. There is no fetch in this file.
import type { CaseGraph, Contact, Fragment } from '../../core/case/types.js';
import { ECHO_ID, type GameCore, type Permission, type ScheduledContact } from '../../core/contracts/index.js';
import { createStreamFilter, hasForeignGroup } from '../../core/filter/index.js';
import { ackLine, partialLine } from '../../core/guided/lines.js';
import type { CastEngine, Turn } from '../../cast/harness.js';
import type { Message } from '../panels/comms/types.js';
import { VOICE_MAX_MS, type Release, type TurnLock } from './turn-lock.js';
import { askLine, closeLine, dialerHint, identityLine, isIdentityQuestion, mediumLine, nudge, partialIn, type Gate, type Role as NudgeRole } from './nudges.js';
import { pick, type Role as InterruptRole } from './interrupts.js';
import { cueOf, mediumOf, openActionOf } from './script.js';
import type { DeliverOptions, GuidedUiPort } from './guided-types.js';

/** What the bridge needs from the screen. App.svelte implements it over the panes. */
export interface UiPort extends GuidedUiPort {
  showTyping(handle: string): void;
  hideTyping(handle: string): void;
  appendToken(handle: string, token: string): void;
  endMessage(handle: string): void;
  addMessage(m: Message): void;
  /** Flips a contact's dot in one frame. */
  setPresence(handle: string, online: boolean, lastSeen?: string): void;
  /** Puts a delivered fragment in its panel (inbox, fax, archive). It does NOT fill the dialer: that waits for `acknowledge`. */
  deliver(f: Fragment, opts?: DeliverOptions): void;
  /** The cold-open email of Beat 1. */
  deliverColdOpen(): void;
}

export interface Voice {
  /** `onStart` fires once, when the first sound starts (or when the voice ends with none). */
  speak(voiceId: string, tokens: AsyncIterable<string>, onStart?: () => void, alive?: () => void): Promise<void>;
  /** One whole authored line: played from the audio pack when it holds the line, else spoken live. */
  speakLine?(voiceId: string, text: string, onStart?: () => void, alive?: () => void): Promise<void>;
}

export interface BridgeDeps {
  graph: CaseGraph;
  core: GameCore;
  cast: CastEngine;
  tts: Voice;
  ui: UiPort;
  denylist: string[];
  loadCard(contact: Contact): Promise<string>;
  onSave(): void;
  sleep?(ms: number): Promise<void>;
  /** Max wait from "typing…" to the first token (shell-ux 4.2). */
  fallbackMs?: number;
  /** Max silence between tokens once the stream has started. A stalled stream is cut here. */
  stallMs?: number;
  now?(): Date;
  /** The turn lock. Optional: without it the bridge behaves as before. */
  lock?: TurnLock;
  /** How long a reveal line waits for its voice to start before the text shows anyway (default 1.5 s). */
  revealMs?: number;
}

export const FALLBACK_LINE = "hold on. the line's breaking up.";
export const MAX_TOKENS = 60;
/** The most the bridge waits for a voice to finish before it moves on. */
const SPEAK_CAP_MS = 75_000;
/** The most a line's text waits for its voice to start. After this it shows anyway, so no text stays hidden. */
const REVEAL_CAP_MS = 12_000;
/** The same wait for an acknowledgement: the dialer waits on it, so a stalled voice must not hold it for long. */
const ACK_CAP_MS = 3_000;
/** The same wait for the reveal lines (App.svelte onanswer): nobody should stare at a blank thread. */
const REVEAL_FAST_MS = 1_500;
const NO_RELEASE: Release = Object.assign(() => {}, { touch() {} });
const HISTORY = 12;
/** How long "typing…" shows on a rung-1 nudge before it stops with no message. */
const ABSENCE_MS = 1800;
const ROLES = ['ally', 'watcher', 'gone', 'voice'];

// Beat 1 script (shell-ux, bible Part 3 beat 1). Pre-authored: no inference.
export const BEAT1_WHO = 'who is this?';
/** No longer said: the player's first line is a real turn now. Kept because the audio pack still holds it (shell/app/audio-lines.ts). */
export const BEAT1_WAITING = "we've been waiting.";
/** The voice's first reply is authored: the 350M model cannot hold its card on a first turn (PR #47). */
export const VOICE_FIRST = 'you called.';
/** Roles whose first reply is authored, not generated. eval-gate --first skips exactly these. */
export const AUTHORED_FIRST: Readonly<Record<string, string>> = { voice: VOICE_FIRST };

/** A queue one side pushes to and the other reads as an async iterable. */
export function channel<T>(): { push(v: T): void; close(): void; iterable: AsyncIterable<T> } {
  const items: T[] = [];
  let closed = false;
  let wake: (() => void) | null = null;
  return {
    push(v) {
      items.push(v);
      wake?.();
    },
    close() {
      closed = true;
      wake?.();
    },
    iterable: {
      async *[Symbol.asyncIterator]() {
        for (;;) {
          while (items.length === 0 && !closed) await new Promise<void>((r) => (wake = r));
          if (items.length === 0) return;
          yield items.shift()!;
        }
      },
    },
  };
}

const timeLabel = (d: Date): string => d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });

export class Bridge {
  private readonly history: Turn[] = [];
  private chain: Promise<unknown> = Promise.resolve();
  private waiter: ((text: string) => void) | null = null;
  private inBeat1 = false;
  private streaming = false; // a contact message is open in the pane
  private queued: Array<() => void> = []; // authored lines waiting for ui.endMessage
  private readonly queuedHolds = new Set<Release>(); // authored lines still waiting for their voice turn
  private voiceTail: Promise<unknown> = Promise.resolve(); // authored voices play one after another
  private readonly sleep: (ms: number) => Promise<void>;
  private readonly interrupts = new Map<string, number>(); // shown interruptions per role (memory only)
  private interruptedThisWindow = false; // at most one interruption per busy window
  private scareBeat = false; // echo, disappearance or reveal: interruptions stay in tier 1
  private speaking: string | null = null; // handle of the contact who spoke last
  // shortcut: memory only, so after a reload the voice's next reply is authored once more; move to SaveState if that reads wrong.
  private readonly firstDone = new Set<string>(); // roles whose authored first reply has been said

  constructor(private readonly d: BridgeDeps) {
    this.sleep = d.sleep ?? ((ms) => new Promise((r) => setTimeout(r, ms)));
    // A new busy window starts when the box is shut and no voice plays; one interruption per window.
    const reopen = (): void => {
      if (!d.lock?.busy && !d.lock?.voicing) this.interruptedThisWindow = false;
    };
    d.lock?.onChange(reopen);
    d.lock?.onVoice(reopen);
  }

  private get ally(): Contact {
    return this.d.graph.contacts[0]!;
  }

  /**
   * Player typed (or spoke) a line. Lines are handled one at a time, in order. `to` is the contact the pane shows
   * as the recipient; without it (or when that contact is gone or offline) the active contact answers.
   */
  onPlayerInput(text: string, to?: string): Promise<void> {
    const t = text.trim();
    if (!t) return Promise.resolve();
    if (this.inBeat1 && !this.waiter) return Promise.resolve(); // Beat 1 is scripted until its question has been asked
    if (this.waiter) {
      // Beat 1: the first line is a real turn (runBeat1 takes it from here). It is not eaten as a handle.
      const w = this.waiter;
      this.waiter = null;
      w(t);
      return Promise.resolve();
    }
    if (this.d.lock?.busy) return Promise.resolve(); // the pane is locked too; this covers a spoken line or a race
    return this.takeTurn(t, to);
  }

  /** One player turn: the hold starts now, then the line goes through the core. `reply` is an authored answer in place of the model. */
  private takeTurn(t: string, to?: string, reply?: string): Promise<void> {
    const lock = this.d.lock;
    // The hold starts now, not when the contact starts: the d1 classifier can take seconds, and the box must stay shut.
    let release: Release | undefined;
    let typing: string | undefined;
    if (lock) {
      typing = this.ally.handle;
      release = lock.enter(typing);
      this.d.ui.showTyping(typing);
    }
    const run = this.chain.then(() => this.handleInput(t, typing, to, reply)).finally(() => release?.());
    this.chain = run.catch(() => {});
    return run;
  }

  /** A hold for something the bridge does not play itself (the reveal). The caller releases it. */
  hold(handle: string): Release {
    return this.d.lock?.enter(handle) ?? NO_RELEASE;
  }

  /** The contact who answers a line sent `to` a handle: that contact when online, else the active one. */
  private speakerFor(to?: string): Contact | null {
    const { core, graph } = this.d;
    const c = to ? graph.contacts.find((x) => x.handle === to && x.id !== 'voice') : undefined;
    const st = c ? core.state.contactStates[c.id] : undefined;
    return c && st?.online && !st.disappeared ? c : core.activeContact();
  }

  private async handleInput(text: string, typing?: string, to?: string, reply?: string): Promise<void> {
    const { core, ui, graph } = this.d;
    const idle = (): void => {
      if (typing) ui.hideTyping(typing); // no contact is scheduled: the cue goes away with the lock
    };
    this.remember({ role: 'player', content: text });
    const r = await core.submitAsync(text); // deterministic; reads the PLAYER's words only
    const speaker = this.speakerFor(to);
    // A finding: the contact says so first, once, then the dialer fills. The next item (if any) comes after it.
    if (r.found && speaker) await this.acknowledge(r.found, r.viaFloor === true, speaker, typing);
    let contact: ScheduledContact | null = null;
    let truncateAt: number | undefined;
    let gone: ReturnType<GameCore['scheduleDisappearance']> = null;
    if (r.unlockedFragment) {
      core.authorise(r.unlockedFragment);
      ui.deliver(r.unlockedFragment, { cue: cueOf(graph, r.unlockedFragment) });
      this.d.onSave(); // every gate unlock (11.9)
    } else {
      gone = core.scheduleDisappearance(this.d.now?.());
      if (gone) {
        contact = gone.contact;
        truncateAt = gone.truncateAt;
      } else if (core.scheduleEcho()) this.d.onSave();
    }
    contact ??= core.scheduleContact();
    if (!contact) {
      // Nothing queued. A plausible try at the open lead gets a useful reply; a line that matched nothing climbs the ladder.
      if (r.partial && speaker) return this.partialReply(speaker, r.partial, typing);
      const laddered = r.nudge ? core.activeContact() : null;
      if (r.nudge && laddered) return this.climb(laddered, r.nudge.gate, r.nudge.rung, typing);
      if (!r.found && speaker && core.currentLead()) return this.absence(speaker, typing); // a lead is open: the cue, then nothing
      return idle();
    }
    // The player wrote to a contact who is online: that contact answers (the cut-off line stays the ally's).
    if (!gone && speaker && contact.id !== speaker.id && contact.id !== 'voice') contact = { ...speaker, authorisedFragment: contact.authorisedFragment };
    if (typing && typing !== contact.handle) ui.hideTyping(typing);
    const scare = gone !== null || contact.authorisedFragment?.id === ECHO_ID;
    this.scareBeat ||= scare;
    try {
      if (reply && r.unlockedFragment && !gone) {
        // Beat 1, "who are you?": the contact's own authored answer stands in for the model.
        ui.hideTyping(contact.handle);
        await this.authoredLine(contact, reply, reply).shown;
      } else await this.scheduleNextContact(contact, truncateAt);
    } finally {
      if (scare) this.scareBeat = false;
    }
    if (gone) {
      ui.setPresence(gone.contact.handle, false, timeLabel(new Date(gone.at))); // one frame, no fade
      this.d.onSave();
      return;
    }
    if (r.unlockedFragment) this.afterFragment(contact, r.unlockedFragment);
  }

  /** The contact accepts a finding: one authored line (the floor's own flat line the first time), then the dialer. */
  private async acknowledge(found: Fragment, viaFloor: boolean, speaker: Contact, typing?: string): Promise<void> {
    const { core, ui, graph } = this.d;
    const role = speaker.id as NudgeRole;
    const line = (viaFloor ? core.floorAck(speaker.id) : null) ?? ackLine(speaker.id);
    if (typing) ui.hideTyping(typing);
    await this.authoredLine(speaker, line, line, ACK_CAP_MS).shown;
    ui.acknowledge?.(found.id, viaFloor ? 'floor' : 'report');
    this.d.onSave();
    if (core.foundIds().length >= graph.fragments.length) {
      const hint = dialerHint(role);
      if (hint) this.authored(speaker, hint, hint);
      ui.dialReady?.();
    }
  }

  /** A plausible but incomplete try: the lead stays open, and the reply says where to look again, never what is there. */
  private async partialReply(speaker: Contact, leadId: string, typing?: string): Promise<void> {
    const lead = this.d.graph.fragments.find((f) => f.id === leadId);
    const line = (lead ? partialIn(speaker.id as NudgeRole, mediumOf(this.d.graph, lead)) : null) ?? partialLine(speaker.id);
    if (typing) this.d.ui.hideTyping(typing);
    await this.authoredLine(speaker, line, line, ACK_CAP_MS).shown;
  }

  /** The cue, then nothing: the lead is open and the line said nothing about it. */
  private async absence(speaker: Contact, typing?: string): Promise<void> {
    if (typing && typing !== speaker.handle) this.d.ui.hideTyping(typing);
    this.d.ui.showTyping(speaker.handle);
    await this.sleep(ABSENCE_MS);
    this.d.ui.hideTyping(speaker.handle);
  }

  /** Rung 1 is absence: the cue, then nothing. Rung 2 is one in-voice line. */
  private async climb(speaker: Contact, gate: string, rung: number, typing?: string): Promise<void> {
    const step = nudge(speaker.id as NudgeRole, gate as Gate, rung);
    if (typing && typing !== speaker.handle) this.d.ui.hideTyping(typing);
    if (step?.kind === 'line') {
      this.d.ui.hideTyping(speaker.handle);
      this.authored(speaker, step.text, step.text);
      return;
    }
    return this.absence(speaker);
  }

  /** After a fragment lands: where to look, what to do with it, and the chip that opens it. All scripted. */
  private afterFragment(speaker: Contact, f: Fragment): void {
    const role = speaker.id as NudgeRole;
    const where = mediumLine(role, mediumOf(this.d.graph, f));
    if (where) this.authored(speaker, where, where);
    const ask = askLine(role);
    if (ask) void this.authoredLine(speaker, ask, ask).shown.then(() => this.d.ui.offerOpen?.(speaker.handle, openActionOf(this.d.graph, f)));
    else this.d.ui.offerOpen?.(speaker.handle, openActionOf(this.d.graph, f));
  }

  /** Before the close-the-case button: the voice says it is optional and final. */
  sayCloseLine(): void {
    const voice = this.d.graph.contacts.find((c) => c.id === 'voice');
    if (voice) this.authored(voice, closeLine(), closeLine());
  }

  /** The reveal sets this around its lines, so a player talking over them gets tier 1 only. */
  setScareBeat(on: boolean): void {
    this.scareBeat = on;
  }

  /**
   * The player tried to type or speak while the lock held. `handle` is the contact the pane shows
   * as speaking; without it, the one who spoke last. Returns true when a line was queued.
   */
  onAttempt(handle?: string): boolean {
    const c = this.d.graph.contacts.find((x) => x.handle === (handle ?? this.speaking));
    return c ? this.interrupt(c.id as InterruptRole) : false;
  }

  /**
   * An authored interruption from `role`. At most one per busy window (a box shut, or a voice still playing),
   * none from a contact who is offline (the lock just holds in silence), tier 1 only in a scare beat, and a counter per role.
   * It is shown after the open message has ended and voiced after the current speech.
   */
  interrupt(role: InterruptRole, n?: number): boolean {
    const lock = this.d.lock;
    if (!lock || !(lock.busy || lock.voicing) || this.interruptedThisWindow || !ROLES.includes(role)) return false;
    const contact = this.d.graph.contacts.find((c) => c.id === role);
    const st = this.d.core.state.contactStates[role];
    if (!contact || st?.disappeared || (st?.online === false && role !== 'voice')) return false;
    this.interruptedThisWindow = true;
    const k = n ?? (this.interrupts.get(role) ?? 0) + 1;
    this.interrupts.set(role, k);
    const line = pick(role, k, this.scareBeat);
    if (!line) return false; // silence is the cap
    this.authored(contact, line, line);
    return true;
  }

  /**
   * Typing indicator, then the model's tokens to the pane and the voice together, then the indicator is gone.
   * `truncateAt` cuts the message at that many characters (the disappearance beat).
   * The box (text hold) opens when the TEXT is complete. The voice may play on: its own hold keeps only the
   * microphone shut, and it has a short cap, so a stalled voice never strands typed play.
   */
  async scheduleNextContact(contact: ScheduledContact, truncateAt?: number): Promise<void> {
    const { ui, cast, tts } = this.d;
    const handle = contact.handle;
    // An authored first reply, through the same path as Beat 1 and the nudges: the lock, its own voice, no model.
    // Not when this turn must carry text the model would say: the echo or a cut-off line.
    const firstLine = AUTHORED_FIRST[contact.id];
    const f = contact.authorisedFragment;
    if (firstLine && !this.firstDone.has(contact.id)) {
      this.firstDone.add(contact.id); // a generated first turn still counts: later turns are never the authored line
      if (truncateAt === undefined && f?.id !== ECHO_ID) {
        ui.hideTyping(handle);
        return this.authored(contact, firstLine, firstLine);
      }
    }
    this.speaking = handle;
    const release = this.d.lock?.enter(handle);
    const voiceHold = this.d.lock?.enterVoice(handle);
    this.streaming = true;
    ui.showTyping(handle);
    const card = await this.d.loadCard(contact).catch(() => `You are ${handle}.`);
    const out = channel<string>();
    // The text shows when its voice starts (or the voice ends, or the cap runs out), never before.
    // The typing cue stays up until then. Filtered text is buffered in `held` and goes to the pane in reveal().
    let held = '';
    let open = false;
    let capTimer: ReturnType<typeof setTimeout> | undefined;
    let openGate!: () => void;
    const gate = new Promise<void>((r) => (openGate = r));
    let deadVoice!: () => void;
    const dead = new Promise<void>((r) => (deadVoice = r)); // the cap ran out with no sound: later lines need not wait for this voice
    const reveal = (): void => {
      if (open) return;
      open = true;
      clearTimeout(capTimer);
      if (held) ui.appendToken(handle, held);
      held = '';
      openGate();
    };
    const spoken = (async () => tts.speak(contact.voiceId, out.iterable, reveal, () => (release?.touch(), voiceHold?.touch())))()
      .catch(() => {}) // the text is the caption: no voice, still a message
      .finally(() => (reveal(), voiceHold?.()));
    // Authored lines (nudges, interruptions) wait for this voice to end; they never talk over it. A voice that never starts is dropped from the wait.
    this.voiceTail = Promise.all([this.voiceTail, Promise.race([this.bounded(spoken, VOICE_MAX_MS), dead])]);
    let filter = createStreamFilter(this.d.denylist);
    let shown = '';
    let cut = false;
    let foreign = false;
    // show() is the only way text reaches the pane and the voice. It takes text the filter has released.
    const show = (released: string): void => {
      if (cut) return;
      let text = released;
      if (truncateAt !== undefined && shown.length + text.length >= truncateAt) {
        text = text.slice(0, truncateAt - shown.length);
        cut = true;
      }
      if (!text) return;
      // The model was never told a group, so any group it says is invented (or a case group it must not say). The line stops here.
      if (hasForeignGroup(shown.slice(-24) + text, [])) {
        foreign = true;
        cut = true;
        return;
      }
      shown += text;
      if (open) ui.appendToken(handle, text);
      else {
        held += text;
        capTimer ??= setTimeout(() => (deadVoice(), reveal()), REVEAL_CAP_MS);
      }
      out.push(text);
      release?.touch();
      voiceHold?.touch();
    };
    const emit = (chunk: string): void => show(filter.push(chunk));

    // A throw while setting up the stream must not leak `streaming` or the hold: it reads as a failed stream.
    let it: AsyncIterator<string> | undefined;
    try {
      it = cast
        .generate({
          characterCard: card,
          conversationHistory: [...this.history],
          authorisedFragment: contact.authorisedFragment,
          maxTokens: MAX_TOKENS,
        })
        [Symbol.asyncIterator]();
    } catch {
      it = undefined;
    }
    // One read from the model, with a deadline. A stream that goes quiet must not hold the queue.
    const read = async (ms: number): Promise<IteratorResult<string> | 'timeout' | 'error'> => {
      let timer: ReturnType<typeof setTimeout> | undefined;
      const limit = new Promise<'timeout'>((r) => (timer = setTimeout(() => r('timeout'), ms)));
      try {
        if (!it) return 'error';
        return await Promise.race([it.next(), limit]);
      } catch {
        return 'error';
      } finally {
        clearTimeout(timer);
      }
    };
    const stop = (): void => void Promise.resolve(it?.return?.(undefined)).catch(() => {});
    const first = await read(this.d.fallbackMs ?? 10_000);
    try {
      if (first === 'timeout' || first === 'error' || first.done) {
        if (first === 'timeout') stop();
        this.fallback(contact, emit);
      } else {
        emit(first.value);
        // Later reads: stop at the cut before asking for another token; give up on a stall or a break.
        while (!cut) {
          const n = await read(this.d.stallMs ?? 10_000);
          if (n === 'timeout') {
            stop();
            break;
          }
          if (n === 'error' || n.done) break; // what was shown stays; the message ends there
          emit(n.value);
        }
        if (cut) stop();
      }
      show(filter.flush());
      if (foreign && !shown) {
        // The first words were an invented group: nothing has been shown. The in-fiction line stands in (a fresh filter, nothing held back).
        foreign = false;
        cut = false;
        filter = createStreamFilter(this.d.denylist);
        this.fallback(contact, emit);
        show(filter.flush());
      }
    } finally {
      out.close(); // the voice has every word now
      if (held) await gate; // the cue stays up until the voice starts; the cap bounds this
      reveal();
      ui.hideTyping(handle);
      ui.endMessage(handle);
      this.streaming = false;
      this.flush(); // authored lines that arrived mid-stream go in now, after the message has ended
      release?.touch();
      // The box opens now, with the text complete. The voice may play on: its own hold keeps the microphone shut.
      release?.();
    }
    if (shown) this.remember({ role: 'contact', content: shown });
  }

  /**
   * Slow or failed inference: the in-fiction line. A fragment's own words are never said here (the cue is a note for the
   * model, in the third person, and the contact's pointer and ask follow as authored lines). Only the echo says its text.
   */
  private fallback(contact: ScheduledContact, emit: (chunk: string) => void): void {
    emit(FALLBACK_LINE + ' ');
    const f = contact.authorisedFragment;
    if (f?.id === ECHO_ID) emit(`"${f.value}"`);
  }

  private remember(t: Turn): void {
    this.history.push(t);
    if (this.history.length > HISTORY) this.history.shift();
  }

  /**
   * Beat 1, pre-authored up to the player's first line: cold-open email, "who is this?". That line is a real turn
   * (core.submit, F1 and the pointer to it follow). "who are you?" gets the contact's own authored answer; anything else
   * gets the model's. Resolves when that turn is done.
   */
  async runBeat1(): Promise<void> {
    const { ui, core } = this.d;
    const handle = this.ally.handle;
    this.inBeat1 = true; // set before any await: input in the first seconds is dropped, not read
    ui.deliverColdOpen();
    await this.sleep(1500);
    ui.showTyping(handle);
    await this.sleep(1200);
    ui.hideTyping(handle);
    // Voiced like every other line (from the audio pack, so no model load is waited on); the text shows with the voice.
    // The player may answer as soon as the text is up: the voice finishing is not waited for.
    await this.authoredLine(this.ally, BEAT1_WHO, BEAT1_WHO).shown;
    const first = await new Promise<string>((r) => (this.waiter = r));
    this.inBeat1 = false;
    core.enterBeat(2);
    await this.takeTurn(first, undefined, isIdentityQuestion(first) ? identityLine() : undefined);
    this.d.onSave();
  }

  /** A permission was refused: the contact claims to know anyway. Fiction only; nothing is read or sent. */
  bluff(permission: Permission, speaker: Contact): void {
    const line = this.d.core.denyPermission(permission);
    if (!line) return;
    this.authored(speaker, line, line);
    this.d.onSave();
  }

  /** Authored lines (Beat 1, payoff, reveal) are not model output, so they skip the stream filter. */
  say(speaker: Contact, text: string, voiced = text): void {
    this.authored(speaker, text, voiced);
  }

  /**
   * The reveal (Beat 8): `lines` in order, `gapMs` apart, the box shut throughout. Each line shows when its voice
   * starts, or after about 1.5 s if no sound has started (a silent, failed or stalled voice). Resolves when the last
   * line is shown; its voice may play on.
   */
  async reveal(speaker: Contact, lines: string[], gapMs = 3000): Promise<void> {
    const release = this.hold(speaker.handle); // one hold across the whole reveal, so the box stays shut in the gaps
    this.scareBeat = true;
    try {
      let last: { shown: Promise<void>; done: Promise<void> } | undefined;
      for (const [i, line] of lines.entries()) {
        if (i > 0) await this.sleep(gapMs);
        last = this.authoredLine(speaker, line, line, this.d.revealMs ?? REVEAL_FAST_MS);
        await last.shown;
      }
      // The scare flag stays up until the last line has been voiced.
      void (last?.done ?? Promise.resolve()).finally(() => (this.scareBeat = false));
    } catch (e) {
      this.scareBeat = false;
      throw e;
    } finally {
      release();
    }
  }

  /** One authored line, resolving when it has been voiced. */
  private authored(speaker: Contact, text: string, voiced: string): Promise<void> {
    return this.authoredLine(speaker, text, voiced).done;
  }

  /**
   * One authored line: a hold, the message, the voice. Never mid-stream: CommsPane.appendToken extends the
   * last message, so a line added while a contact is streaming would swallow its next tokens.
   * `shown` resolves when the text is in the pane (the box may open); `done` when the voice has finished.
   * The text hold starts when this line's turn starts and ends when the text is shown, not when the voice ends.
   */
  private authoredLine(speaker: Contact, text: string, voiced: string, capMs = REVEAL_CAP_MS): { shown: Promise<void>; done: Promise<void> } {
    this.speaking = speaker.handle;
    const lock = this.d.lock;
    let shownNow!: () => void;
    const shown = new Promise<void>((r) => (shownNow = r));
    let unlink!: () => void;
    const link = new Promise<void>((r) => (unlink = r)); // the next line need not wait for a voice that never started
    const touchQueued = (): void => this.queuedHolds.forEach((h) => h.touch()); // a line waiting behind others is alive
    let release: Release | undefined;
    let called = false;
    let capTimer: ReturnType<typeof setTimeout> | undefined;
    const add = (): void => {
      this.d.ui.addMessage({ handle: speaker.handle, time: timeLabel(this.now()), text, fromPlayer: false });
      if (release) this.queuedHolds.delete(release);
      release?.(); // the text is complete: the box opens
      shownNow();
    };
    // The message shows when this line's voice starts (after the earlier voices and the pack lookup).
    const showMessage = (viaCap = false): void => {
      if (called) return;
      called = true;
      clearTimeout(capTimer);
      if (viaCap) unlink();
      // Never mid-stream: a model message is open in the pane and would swallow this one.
      if (this.streaming) this.queued.push(add);
      else add();
    };
    const run = (): Promise<void> => {
      const p = this.voiceTail
        .then(async () => {
          release = lock?.enter(speaker.handle);
          if (release) this.queuedHolds.add(release);
          const voiceHold = lock?.enterVoice(speaker.handle);
          touchQueued(); // this line's turn starts now, not when it was queued
          capTimer = setTimeout(() => showMessage(true), capMs);
          try {
            const { tts } = this.d;
            // The cap counts from this line's own start: a voice that never ends frees the line behind it after VOICE_MAX_MS.
            await this.bounded(tts.speakLine ? tts.speakLine(speaker.voiceId, voiced, () => showMessage(), touchQueued) : tts.speak(speaker.voiceId, (async function* () { yield voiced; })(), () => showMessage(), touchQueued), VOICE_MAX_MS);
          } finally {
            showMessage(); // no sound, a failure or a silent voice: the text still shows
            touchQueued();
            voiceHold?.();
          }
        })
        .catch(() => {});
      this.voiceTail = Promise.race([p, link]);
      return p.then(() => {
        showMessage(); // a queue that never drains must not hide this text for good
        unlink();
      });
    };
    // Resolves when this line has been voiced. A line parked behind a streaming message does not wait for it.
    if (this.streaming) {
      this.queued.push(() => void run());
      return { shown, done: Promise.resolve() };
    }
    return { shown, done: run() };
  }

  private flush(): void {
    const q = this.queued;
    this.queued = [];
    for (const run of q) run();
  }

  /** Waits for a promise, but never longer than `ms` (the voice cap): a voice that never ends must not hold the queue. */
  private async bounded(p: Promise<unknown>, ms = SPEAK_CAP_MS): Promise<void> {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const cap = new Promise<void>((r) => (timer = setTimeout(r, ms)));
    try {
      await Promise.race([p, cap]);
    } finally {
      clearTimeout(timer);
    }
  }

  private now(): Date {
    return this.d.now?.() ?? new Date();
  }
}
