// One derived "busy" for the whole shell: a contact is typing or speaking (or an authored line is).
// No Svelte in here. The Bridge takes holds; App.svelte reads busy / onChange (later wiring item).
//
// Holds are counted, so a run of lines (the reveal says four) stays locked between lines.
// Watchdog: a hold with no progress for STALL_MS, or any hold older than MAX_MS, is released
// and the console gets one warning. A dead AudioContext can never deadlock the UI.

export const STALL_MS = 30_000;
export const MAX_MS = 75_000;

/** Call to end the hold. `touch()` says "still alive" and restarts the stall timer. Safe to call twice. */
export type Release = (() => void) & { touch(): void };

export interface TurnLockOpts {
  stallMs?: number;
  maxMs?: number;
  warn?(msg: string): void;
}

interface Hold {
  handle: string;
  stall: ReturnType<typeof setTimeout>;
  max: ReturnType<typeof setTimeout>;
}

export class TurnLock {
  private readonly holds = new Set<Hold>();
  private readonly listeners = new Set<(busy: boolean, handle: string | null) => void>();
  private readonly attempts = new Map<string, number>();
  private readonly stallMs: number;
  private readonly maxMs: number;
  private readonly warn: (msg: string) => void;
  private warned = false;
  private shownBusy = false; // what listeners last heard
  private shownHandle: string | null = null;
  private disposed = false;

  constructor(o: TurnLockOpts = {}) {
    this.stallMs = o.stallMs ?? STALL_MS;
    this.maxMs = o.maxMs ?? MAX_MS;
    this.warn = o.warn ?? ((m) => console.warn(m));
  }

  get busy(): boolean {
    return this.holds.size > 0;
  }

  /** Takes one hold for `handle`. After dispose() it hands back a no-op. */
  enter(handle: string): Release {
    if (this.disposed) return Object.assign(() => {}, { touch() {} });
    const hold: Hold = {
      handle,
      stall: setTimeout(() => this.expire(hold, 'stalled'), this.stallMs),
      max: setTimeout(() => this.expire(hold, 'too long'), this.maxMs),
    };
    this.holds.add(hold);
    this.emit();
    const release = (): void => this.drop(hold);
    return Object.assign(release, {
      touch: () => {
        if (!this.holds.has(hold)) return;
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
    for (const h of this.holds) this.clear(h);
    this.holds.clear();
    this.emit();
    this.listeners.clear();
  }

  private expire(hold: Hold, why: string): void {
    if (!this.holds.has(hold)) return;
    if (!this.warned) {
      this.warned = true;
      this.warn(`turn lock: released a hold on ${hold.handle} (${why})`);
    }
    this.drop(hold);
  }

  private drop(hold: Hold): void {
    if (!this.holds.delete(hold)) return;
    this.clear(hold);
    this.emit();
  }

  private clear(h: Hold): void {
    clearTimeout(h.stall);
    clearTimeout(h.max);
  }

  /** Tells listeners when busy or the newest hold's handle changed, so "who is talking" stays true across nested holds. */
  private emit(): void {
    let last: string | null = null;
    for (const h of this.holds) last = h.handle;
    if (this.busy === this.shownBusy && last === this.shownHandle) return;
    this.shownBusy = this.busy;
    this.shownHandle = last;
    for (const cb of [...this.listeners]) cb(this.busy, last);
  }
}
