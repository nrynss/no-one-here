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
}

export const FALLBACK_LINE = "hold on. the line's breaking up.";
export const MAX_TOKENS = 60;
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
    const run = this.chain.then(() => this.handleInput(t));
    this.chain = run.catch(() => {});
    return run;
  }

  private async handleInput(text: string): Promise<void> {
    const { core, ui } = this.d;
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
    if (!contact) return;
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
    ui.showTyping(handle);
    const card = await this.d.loadCard(contact).catch(() => `You are ${handle}.`);
    const out = channel<string>();
    tts.speak(contact.voiceId, out.iterable).catch(() => {}); // the text is the caption: no voice, still a message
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
    };
    const emit = (chunk: string): void => show(filter.push(chunk));

    const it = cast
      .generate({
        characterCard: card,
        conversationHistory: [...this.history],
        authorisedFragment: contact.authorisedFragment,
        maxTokens: MAX_TOKENS,
      })
      [Symbol.asyncIterator]();
    // One read from the model, with a deadline. A stream that goes quiet must not hold the queue.
    const read = async (ms: number): Promise<IteratorResult<string> | 'timeout' | 'error'> => {
      let timer: ReturnType<typeof setTimeout> | undefined;
      const limit = new Promise<'timeout'>((r) => (timer = setTimeout(() => r('timeout'), ms)));
      try {
        return await Promise.race([it.next(), limit]);
      } catch {
        return 'error';
      } finally {
        clearTimeout(timer);
      }
    };
    const stop = (): void => void Promise.resolve(it.return?.(undefined)).catch(() => {});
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
    this.d.ui.addMessage({ handle: speaker.handle, time: timeLabel(this.now()), text: line, fromPlayer: false });
    void this.d.tts.speak(speaker.voiceId, (async function* () { yield line; })()).catch(() => {});
    this.d.onSave();
  }

  /** Authored lines (Beat 1, payoff, reveal) are not model output, so they skip the stream filter. */
  say(speaker: Contact, text: string, voiced = text): void {
    this.d.ui.addMessage({ handle: speaker.handle, time: timeLabel(this.now()), text, fromPlayer: false });
    void this.d.tts.speak(speaker.voiceId, (async function* () { yield voiced; })()).catch(() => {});
  }

  private now(): Date {
    return this.d.now?.() ?? new Date();
  }
}
