// The game-loop bridge (design.md "Game-loop bridge"): a thin event loop between the deterministic
// GameCore and the shell. No Svelte in here, so it runs under test with a mock cast engine.
//
// Hard rules kept here:
//  - Every model token goes through the stream filter BEFORE it reaches the pane, the voice or the history.
//  - The model never unlocks progress. Only core.submit() unlocks, and it reads PLAYER text only.
//  - Nothing here sends player data anywhere. There is no fetch in this file.
import type { CaseGraph, Contact, Fragment } from '../../core/case/types.js';
import { ECHO_ID, type GameCore, type Permission, type ScheduledContact } from '../../core/contracts/index.js';
import { createStreamFilter } from '../../core/filter/index.js';
import type { CastEngine, Turn } from '../../cast/harness.js';
import type { Message } from '../panels/comms/types.js';
import type { Release, TurnLock } from './turn-lock.js';
import { closeLine, dialerHint, mediumLine, nudge, type Gate, type Medium, type Role as NudgeRole } from './nudges.js';
import { pick, type Role as InterruptRole } from './interrupts.js';
import { voicemailFor } from './voicemail.js';

/** What the bridge needs from the screen. App.svelte implements it over the panes. */
export interface UiPort {
  showTyping(handle: string): void;
  hideTyping(handle: string): void;
  appendToken(handle: string, token: string): void;
  endMessage(handle: string): void;
  addMessage(m: Message): void;
  /** Flips a contact's dot in one frame. */
  setPresence(handle: string, online: boolean, lastSeen?: string): void;
  /** Puts an unlocked fragment in its panel (inbox, fax, archive, dialer). */
  deliver(f: Fragment): void;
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
}

export const FALLBACK_LINE = "hold on. the line's breaking up.";
export const MAX_TOKENS = 60;
/** The most the bridge waits for a voice to finish before it moves on (the lock's own cap is 75 s). */
const SPEAK_CAP_MS = 75_000;
/** The most a line's text waits for its voice to start. After this it shows anyway, so no text stays hidden. */
const REVEAL_CAP_MS = 12_000;
const NO_RELEASE: Release = Object.assign(() => {}, { touch() {} });
const HISTORY = 12;
/** How long "typing…" shows on a rung-1 nudge before it stops with no message. */
const ABSENCE_MS = 1800;
const ROLES = ['ally', 'watcher', 'gone', 'voice'];

/** Where a fragment landed, as the word the ally says. Chat fragments are said in chat (the F2 voicemail is the one exception). */
function mediumOf(graph: CaseGraph, f: Fragment): Medium | null {
  if (f.medium === 'email') return 'mail';
  if (f.medium === 'fax' || f.medium === 'archive') return f.medium;
  return voicemailFor(graph.seed, f) ? 'voicemail' : null;
}

// Beat 1 script (shell-ux, bible Part 3 beat 1). Pre-authored: no inference.
export const BEAT1_WHO = 'who is this?';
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
    d.lock?.onChange((busy) => {
      if (!busy) this.interruptedThisWindow = false;
    });
  }

  private get ally(): Contact {
    return this.d.graph.contacts[0]!;
  }

  /** Player typed (or spoke) a line. Lines are handled one at a time, in order. */
  onPlayerInput(text: string): Promise<void> {
    const t = text.trim();
    if (!t) return Promise.resolve();
    if (this.inBeat1 && !this.waiter) return Promise.resolve(); // Beat 1 is scripted: nothing reaches the core or the model
    if (this.waiter) {
      // Beat 1: the handle. It is not a fact and goes nowhere but the script.
      const w = this.waiter;
      this.waiter = null;
      w(t);
      return Promise.resolve();
    }
    const lock = this.d.lock;
    if (lock?.busy) return Promise.resolve(); // the pane is locked too; this covers a spoken line or a race
    // The hold starts now, not when the contact starts: the d1 classifier can take seconds, and the box must stay shut.
    let release: Release | undefined;
    let typing: string | undefined;
    if (lock) {
      typing = this.ally.handle;
      release = lock.enter(typing);
      this.d.ui.showTyping(typing);
    }
    const run = this.chain.then(() => this.handleInput(t, typing)).finally(() => release?.());
    this.chain = run.catch(() => {});
    return run;
  }

  /** A hold for something the bridge does not play itself (the voicemail). The caller releases it. */
  hold(handle: string): Release {
    return this.d.lock?.enter(handle) ?? NO_RELEASE;
  }

  private async handleInput(text: string, typing?: string): Promise<void> {
    const { core, ui } = this.d;
    const idle = (): void => {
      if (typing) ui.hideTyping(typing); // no contact is scheduled: the cue goes away with the lock
    };
    this.remember({ role: 'player', content: text });
    const r = await core.submitAsync(text); // deterministic; reads the PLAYER's words only
    let contact: ScheduledContact | null = null;
    let truncateAt: number | undefined;
    let gone: ReturnType<GameCore['scheduleDisappearance']> = null;
    if (r.unlockedFragment) {
      core.authorise(r.unlockedFragment);
      ui.deliver(r.unlockedFragment);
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
      // Nothing queued. A line that matched no contract climbs the ladder: absence, then words (rung 3 is a fragment, above).
      const speaker = r.nudge ? core.activeContact() : null;
      if (r.nudge && speaker) return this.climb(speaker, r.nudge.gate, r.nudge.rung, typing);
      return idle();
    }
    if (typing && typing !== contact.handle) ui.hideTyping(typing);
    const scare = gone !== null || contact.authorisedFragment?.id === ECHO_ID;
    this.scareBeat ||= scare;
    try {
      await this.scheduleNextContact(contact, truncateAt);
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

  /** Rung 1 is absence: the cue, then nothing. Rung 2 is one in-voice line. */
  private async climb(speaker: Contact, gate: string, rung: number, typing?: string): Promise<void> {
    const step = nudge(speaker.id as NudgeRole, gate as Gate, rung);
    if (typing && typing !== speaker.handle) this.d.ui.hideTyping(typing);
    if (step?.kind === 'line') {
      this.d.ui.hideTyping(speaker.handle);
      this.authored(speaker, step.text, step.text);
      return;
    }
    this.d.ui.showTyping(speaker.handle);
    await this.sleep(ABSENCE_MS);
    this.d.ui.hideTyping(speaker.handle);
  }

  /** After a fragment lands: where to look, then (when the last group is in) the dialer. All scripted. */
  private afterFragment(speaker: Contact, f: Fragment): void {
    const role = speaker.id as NudgeRole;
    const m = mediumOf(this.d.graph, f);
    const where = m ? mediumLine(role, m) : null;
    if (where) this.authored(speaker, where, where);
    if (this.d.core.state.unlockedFragments.length >= this.d.graph.fragments.length) {
      const hint = dialerHint(role);
      if (hint) this.authored(speaker, hint, hint);
    }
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
   * An authored interruption from `role`. At most one per busy window, none from a contact who is
   * offline (the lock just holds in silence), tier 1 only in a scare beat, and a counter per role.
   * It is shown after the open message has ended and voiced after the current speech.
   */
  interrupt(role: InterruptRole, n?: number): boolean {
    if (!this.d.lock?.busy || this.interruptedThisWindow || !ROLES.includes(role)) return false;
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
   */
  async scheduleNextContact(contact: ScheduledContact, truncateAt?: number): Promise<void> {
    const { ui, cast, tts } = this.d;
    const handle = contact.handle;
    // An authored first reply, through the same path as Beat 1 and the nudges: the lock, its own voice, no model.
    // Not when this turn must carry text the model would say: the echo, a cut-off line, or a chat fragment with no other home.
    const firstLine = AUTHORED_FIRST[contact.id];
    const f = contact.authorisedFragment;
    if (firstLine && !this.firstDone.has(contact.id)) {
      this.firstDone.add(contact.id); // a generated first turn still counts: later turns are never the authored line
      if (truncateAt === undefined && f?.id !== ECHO_ID && (!f || mediumOf(this.d.graph, f) !== null)) {
        ui.hideTyping(handle);
        return this.authored(contact, firstLine, firstLine);
      }
    }
    this.speaking = handle;
    const release = this.d.lock?.enter(handle);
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
    const reveal = (): void => {
      if (open) return;
      open = true;
      clearTimeout(capTimer);
      if (held) ui.appendToken(handle, held);
      held = '';
      openGate();
    };
    const spoken = (async () => tts.speak(contact.voiceId, out.iterable, reveal, () => release?.touch()))()
      .catch(() => {}) // the text is the caption: no voice, still a message
      .finally(reveal);
    // Authored lines (nudges, interruptions) wait for this voice to end; they never talk over it.
    this.voiceTail = Promise.all([this.voiceTail, this.bounded(spoken)]);
    const filter = createStreamFilter(this.d.denylist);
    let shown = '';
    let cut = false;
    // show() is the only way text reaches the pane and the voice. It takes text the filter has released.
    const show = (released: string): void => {
      if (cut) return;
      let text = released;
      if (truncateAt !== undefined && shown.length + text.length >= truncateAt) {
        text = text.slice(0, truncateAt - shown.length);
        cut = true;
      }
      if (!text) return;
      shown += text;
      if (open) ui.appendToken(handle, text);
      else {
        held += text;
        capTimer ??= setTimeout(reveal, REVEAL_CAP_MS);
      }
      out.push(text);
      release?.touch();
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
    } finally {
      out.close(); // the voice has every word now
      if (held) await gate; // the cue stays up until the voice starts; the cap bounds this
      reveal();
      ui.hideTyping(handle);
      ui.endMessage(handle);
      this.streaming = false;
      this.flush(); // authored lines that arrived mid-stream go in now, after the message has ended
      release?.touch();
      // The lock lasts until the voice has finished, not until the last token.
      if (release) await this.bounded(spoken);
      release?.();
    }
    if (shown) this.remember({ role: 'contact', content: shown });
  }

  /** Slow or failed inference: the in-fiction line, then the authorised text itself (shell-ux 4.2). */
  private fallback(contact: ScheduledContact, emit: (chunk: string) => void): void {
    emit(FALLBACK_LINE + ' ');
    const f = contact.authorisedFragment;
    if (f && f.id !== ECHO_ID) emit(f.value);
    else if (f) emit(`"${f.value}"`);
  }

  private remember(t: Turn): void {
    this.history.push(t);
    if (this.history.length > HISTORY) this.history.shift();
  }

  /**
   * Beat 1, pre-authored: cold-open email, "who is this?", the player's handle, "we've been waiting.".
   * No inference. Resolves once the script is done; input arriving meanwhile is the handle.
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
    await this.authored(this.ally, BEAT1_WHO, BEAT1_WHO);
    await new Promise<string>((r) => (this.waiter = r));
    ui.showTyping(handle);
    await this.sleep(2500); // "a long pause"
    ui.hideTyping(handle);
    await this.authored(this.ally, BEAT1_WAITING, BEAT1_WAITING); // done before Beat 2 so the two voices never cross
    core.enterBeat(2);
    this.inBeat1 = false;
    this.d.onSave();
  }

  /** Beat 2: the first live call. The ally opens; no fragment is attached, so nothing can unlock. */
  startBeat2(): Promise<void> {
    this.d.core.enterBeat(2);
    const run = this.chain.then(() => this.scheduleNextContact({ ...this.ally }));
    this.chain = run.catch(() => {});
    return run;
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
   * One authored line: a hold, the message, the voice. Never mid-stream: CommsPane.appendToken extends the
   * last message, so a line added while a contact is streaming would swallow its next tokens.
   */
  private authored(speaker: Contact, text: string, voiced: string): Promise<void> {
    this.speaking = speaker.handle;
    const release = this.d.lock?.enter(speaker.handle);
    if (release) this.queuedHolds.add(release);
    const touchQueued = (): void => this.queuedHolds.forEach((h) => h.touch()); // a line waiting behind others is alive
    const run = (): Promise<void> => {
      // The message shows when this line's voice starts (after the earlier voices and the pack lookup).
      let called = false;
      let capTimer: ReturnType<typeof setTimeout> | undefined;
      const add = (): void => this.d.ui.addMessage({ handle: speaker.handle, time: timeLabel(this.now()), text, fromPlayer: false });
      const showMessage = (): void => {
        if (called) return;
        called = true;
        clearTimeout(capTimer);
        // Never mid-stream: a model message is open in the pane and would swallow this one.
        if (this.streaming) this.queued.push(add);
        else add();
      };
      const p = this.voiceTail
        .then(async () => {
          touchQueued(); // this line's turn starts now, not when it was queued
          capTimer = setTimeout(showMessage, REVEAL_CAP_MS);
          try {
            const { tts } = this.d;
            await (tts.speakLine ? tts.speakLine(speaker.voiceId, voiced, showMessage, touchQueued) : tts.speak(speaker.voiceId, (async function* () { yield voiced; })(), showMessage, touchQueued));
          } finally {
            showMessage(); // no sound, a failure or a silent voice: the text still shows
            touchQueued();
          }
        })
        .catch(() => {});
      this.voiceTail = p;
      return this.bounded(p).then(() => {
        showMessage(); // a queue that never drains must not hide this text for good
        if (release) this.queuedHolds.delete(release);
        release?.();
      });
    };
    // Resolves when this line has been voiced. A line parked behind a streaming message does not wait for it.
    if (this.streaming) {
      this.queued.push(() => void run());
      return Promise.resolve();
    }
    return run();
  }

  private flush(): void {
    const q = this.queued;
    this.queued = [];
    for (const run of q) run();
  }

  /** Waits for a promise, but never longer than SPEAK_CAP_MS: a voice that never ends must not hold the queue. */
  private async bounded(p: Promise<unknown>): Promise<void> {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const cap = new Promise<void>((r) => (timer = setTimeout(r, SPEAK_CAP_MS)));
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
