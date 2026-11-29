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
  speak(voiceId: string, tokens: AsyncIterable<string>): Promise<void>;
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
const NO_RELEASE: Release = Object.assign(() => {}, { touch() {} });
const HISTORY = 12;

// Beat 1 script (shell-ux, bible Part 3 beat 1). Pre-authored: no inference.
export const BEAT1_WHO = 'who is this?';
export const BEAT1_WAITING = "we've been waiting.";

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

  constructor(private readonly d: BridgeDeps) {
    this.sleep = d.sleep ?? ((ms) => new Promise((r) => setTimeout(r, ms)));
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
    if (!contact) return idle();
    if (typing && typing !== contact.handle) ui.hideTyping(typing);
    await this.scheduleNextContact(contact, truncateAt);
    if (gone) {
      ui.setPresence(gone.contact.handle, false, timeLabel(new Date(gone.at))); // one frame, no fade
      this.d.onSave();
    }
  }

  /**
   * Typing indicator, then the model's tokens to the pane and the voice together, then the indicator is gone.
   * `truncateAt` cuts the message at that many characters (the disappearance beat).
   */
  async scheduleNextContact(contact: ScheduledContact, truncateAt?: number): Promise<void> {
    const { ui, cast, tts } = this.d;
    const handle = contact.handle;
    const release = this.d.lock?.enter(handle);
    this.streaming = true;
    ui.showTyping(handle);
    const card = await this.d.loadCard(contact).catch(() => `You are ${handle}.`);
    const out = channel<string>();
    const spoken = (async () => tts.speak(contact.voiceId, out.iterable))().catch(() => {}); // the text is the caption: no voice, still a message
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
      ui.appendToken(handle, text);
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
      ui.hideTyping(handle);
      ui.endMessage(handle);
      out.close();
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
    ui.addMessage({ handle, time: timeLabel(this.now()), text: BEAT1_WHO, fromPlayer: false });
    await new Promise<string>((r) => (this.waiter = r));
    ui.showTyping(handle);
    await this.sleep(2500); // "a long pause"
    ui.hideTyping(handle);
    ui.addMessage({ handle, time: timeLabel(this.now()), text: BEAT1_WAITING, fromPlayer: false });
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
  private authored(speaker: Contact, text: string, voiced: string): void {
    const release = this.d.lock?.enter(speaker.handle);
    if (release) this.queuedHolds.add(release);
    const touchQueued = (): void => this.queuedHolds.forEach((h) => h.touch()); // a line waiting behind others is alive
    const run = (): void => {
      this.d.ui.addMessage({ handle: speaker.handle, time: timeLabel(this.now()), text, fromPlayer: false });
      const p = this.voiceTail
        .then(async () => {
          touchQueued(); // this line's turn starts now, not when it was queued
          try {
            await this.d.tts.speak(speaker.voiceId, (async function* () { yield voiced; })());
          } finally {
            touchQueued();
          }
        })
        .catch(() => {});
      this.voiceTail = p;
      void this.bounded(p).then(() => {
        if (release) this.queuedHolds.delete(release);
        release?.();
      });
    };
    if (this.streaming) this.queued.push(run);
    else run();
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
