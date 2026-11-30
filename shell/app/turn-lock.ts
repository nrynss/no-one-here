// One derived "busy" for the whole shell: a contact is typing or speaking (or an authored line is).
// No Svelte in here. The Bridge takes holds; App.svelte reads busy / onChange (later wiring item).
//
// Holds are counted, so a run of lines (the reveal says four) stays locked between lines.
// Two kinds of hold. A TEXT hold (enter) is a contact typing or a line not shown yet: it shuts the input.
// A VOICE hold (enterVoice) is a voice still playing after its text is complete: it does NOT shut the input,
// it only keeps the microphone closed (`voicing`). A stalled voice must never strand typed play, so its cap is short.
// Watchdog: a hold with no progress for STALL_MS, or any hold older than its cap, is released
// and the console gets one warning. A dead AudioContext can never deadlock the UI.

export const STALL_MS = 30_000;
export const MAX_MS = 75_000;
/** The longest a voice-only hold lasts. After this the microphone opens again whatever the audio does. */
export const VOICE_MAX_MS = 20_000;

/** Call to end the hold. `touch()` says "still alive" and restarts the stall timer. Safe to call twice. */
export type Release = (() => void) & { touch(): void };

export interface TurnLockOpts {
  stallMs?: number;
  maxMs?: number;
  voiceMaxMs?: number;
  warn?(msg: string): void;
}

interface Hold {
  handle: string;
  voice: boolean;
  stall: ReturnType<typeof setTimeout>;
  max: ReturnType<typeof setTimeout>;
}

export class TurnLock {
  private readonly holds = new Set<Hold>();
  private readonly voices = new Set<Hold>();
  private readonly voiceListeners = new Set<(voicing: boolean) => void>();
  private shownVoicing = false;
  private readonly listeners = new Set<(busy: boolean, handle: string | null) => void>();
  private readonly attempts = new Map<string, number>();
  private readonly stallMs: number;
  private readonly maxMs: number;
  private readonly voiceMaxMs: number;
  private readonly warn: (msg: string) => void;
  private warned = false;
  private shownBusy = false; // what listeners last heard
  private shownHandle: string | null = null;
  private disposed = false;

  constructor(o: TurnLockOpts = {}) {
    this.stallMs = o.stallMs ?? STALL_MS;
    this.maxMs = o.maxMs ?? MAX_MS;
    this.voiceMaxMs = o.voiceMaxMs ?? VOICE_MAX_MS;
    this.warn = o.warn ?? ((m) => console.warn(m));
  }

  get busy(): boolean {
    return this.holds.size > 0;
  }

  /** True while a voice plays on after its text is complete. The input is open; the microphone stays shut. */
  get voicing(): boolean {
    return this.voices.size > 0;
  }

  /** Takes one VOICE hold: the microphone stays shut, the input does not. Capped at VOICE_MAX_MS. After dispose() a no-op. */
  enterVoice(handle: string): Release {
    return this.take(handle, true);
  }

  /** Called when `voicing` flips. Returns an unsubscribe. */
  onVoice(cb: (voicing: boolean) => void): () => void {
    this.voiceListeners.add(cb);
    return () => this.voiceListeners.delete(cb);
  }

  /** Takes one hold for `handle`. After dispose() it hands back a no-op. */
  enter(handle: string): Release {
    return this.take(handle, false);
  }

  private take(handle: string, voice: boolean): Release {
    if (this.disposed) return Object.assign(() => {}, { touch() {} });
    const set = voice ? this.voices : this.holds;
    const hold: Hold = {
      handle,
      voice,
      stall: setTimeout(() => this.expire(hold, 'stalled'), this.stallMs),
      max: setTimeout(() => this.expire(hold, 'too long'), voice ? this.voiceMaxMs : this.maxMs),
    };
    set.add(hold);
    this.emit();
    const release = (): void => this.drop(hold);
    return Object.assign(release, {
      touch: () => {
        if (!set.has(hold)) return;
        clearTimeout(hold.stall);
        hold.stall = setTimeout(() => this.expire(hold, 'stalled'), this.stallMs);
      },
    });
  }

  /**
   * The player tried to type or speak while busy. Returns how many times that has happened
   * for this role (1 the first time). Counted per role, so the watcher's tiers are not used up by the ally.
   */
  attempt(role: string): number {
    const n = (this.attempts.get(role) ?? 0) + 1;
    this.attempts.set(role, n);
    return n;
  }

  /** Called when busy flips or the newest hold's handle changes. `handle` is that newest handle, null when idle. Returns an unsubscribe. */
  onChange(cb: (busy: boolean, handle: string | null) => void): () => void {
    this.listeners.add(cb);
    return () => this.listeners.delete(cb);
  }

  /** Releases everything and stops the timers. */
  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    for (const h of [...this.holds, ...this.voices]) this.clear(h);
    this.holds.clear();
    this.voices.clear();
    this.emit();
    this.listeners.clear();
    this.voiceListeners.clear();
  }

  private expire(hold: Hold, why: string): void {
    if (!(hold.voice ? this.voices : this.holds).has(hold)) return;
    if (!this.warned) {
      this.warned = true;
      this.warn(`turn lock: released a hold on ${hold.handle} (${why})`);
    }
    this.drop(hold);
  }

  private drop(hold: Hold): void {
    if (!(hold.voice ? this.voices : this.holds).delete(hold)) return;
    this.clear(hold);
    this.emit();
  }

  private clear(h: Hold): void {
    clearTimeout(h.stall);
    clearTimeout(h.max);
  }

  /** Tells listeners when busy or the newest hold's handle changed, so "who is talking" stays true across nested holds. */
  private emit(): void {
    if (this.voicing !== this.shownVoicing) {
      this.shownVoicing = this.voicing;
      for (const cb of [...this.voiceListeners]) cb(this.voicing);
    }
    let last: string | null = null;
    for (const h of this.holds) last = h.handle;
    if (this.busy === this.shownBusy && last === this.shownHandle) return;
    this.shownBusy = this.busy;
    this.shownHandle = last;
    for (const cb of [...this.listeners]) cb(this.busy, last);
  }
}
