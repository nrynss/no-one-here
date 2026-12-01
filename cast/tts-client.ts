import type { Contact } from '../core/case/types.js';
import type { TtsRequest, TtsResponse } from './tts-protocol.js';
import { PACK_SAMPLE_RATE, type AudioPack } from './audio-pack.js';
import type { AudioBufferLike } from '../shell/audio/TelephoneFilter.js';

// The slice of Worker this client needs, so tests can pass a fake.
export interface TtsWorkerLike {
  postMessage(msg: TtsRequest): void;
  onmessage: ((e: { data: TtsResponse }) => void) | null;
  terminate(): void;
}

// The slice of TelephoneFilter this client needs.
export interface LineLike {
  process(pcm: Float32Array, sampleRate: 24000): AudioBufferLike;
  play(buf: AudioBufferLike): Promise<number>;
  /** Context clock in seconds. Optional so old mocks compile; without it speak() ends at synthesis end. */
  readonly now?: number;
}

function once(fn?: () => void): (() => void) | undefined {
  let called = false;
  return fn && (() => (called ? undefined : ((called = true), fn())));
}

/** How often a line that is still playing tells the caller it is alive. Well under the turn lock's 30 s stall. */
export const ALIVE_MS = 5000;

interface Pending {
  resolve(): void;
  reject(e: Error): void;
}

// Main-thread wrapper around tts.worker.ts. Every chunk goes through the telephone line before it is heard.
export class TtsClient {
  private readonly pending = new Map<string, Pending>();
  private readonly readyPromise: Promise<void>;
  private chain: Promise<unknown> = Promise.resolve();
  private nextId = 0;
  private known: readonly string[] = [];
  private disposed = false;
  private playEnd = 0; // context-clock time the last queued chunk ends
  private readonly starts = new Map<string, () => void>(); // per speak: called once, when its first sound starts
  private readonly alives = new Map<string, () => void>(); // per speak: called when a chunk of it arrives

  constructor(
    private readonly worker: TtsWorkerLike,
    private readonly line: LineLike,
    private readonly pack?: Pick<AudioPack, 'get'>,
  ) {
    let resolve!: () => void;
    let reject!: (e: Error) => void;
    this.readyPromise = new Promise<void>((res, rej) => {
      resolve = res;
      reject = rej;
    });
    this.readyPromise.catch(() => {});
    worker.onmessage = (e) => {
      const m = e.data;
      if (m.type === 'ready') resolve();
      else if (m.type === 'audioChunk') {
        this.alives.get(m.id)?.(); // synthesis is making progress
        // Playback is queued in arrival order; the line keeps the chunks gapless.
        this.chain = this.chain
          .then(async () => {
            const buf = this.line.process(m.pcm, m.sampleRate);
            this.playEnd = await this.line.play(buf);
            this.signalStart(m.id, this.playEnd - buf.duration);
          })
          .catch(() => {});
      } else if (m.type === 'done') {
        const p = this.pending.get(m.id);
        this.pending.delete(m.id);
        p?.resolve();
      } else if (m.type === 'error') {
        if (m.id === '') reject(new Error(m.message));
        const p = this.pending.get(m.id);
        this.pending.delete(m.id);
        p?.reject(new Error(m.message));
      }
    };
  }

  ready(): Promise<void> {
    return this.readyPromise;
  }

  // Registers the case's contacts. The worker refuses two contacts with one voice.
  setContacts(contacts: Pick<Contact, 'id' | 'voiceId'>[]): void {
    this.worker.postMessage({ type: 'contacts', contacts });
  }

  // Voices a token stream as it arrives. Resolves when the last chunk has finished playing
  // (or, with a line that has no clock, when the worker has sent every sentence).
  // `onStart` is called once: when the first sound of this line starts, or when the line ends without sound.
  // `alive` is called when a chunk arrives and every ALIVE_MS while sound is playing: the caller's stall watchdog.
  async speak(voiceId: string, tokenStream: AsyncIterable<string>, start?: () => void, alive?: () => void): Promise<void> {
    if (this.known.length === 0) return this.speakLive(voiceId, tokenStream, start, alive);
    const onStart = once(start);
    const stopAlive = this.keepAlive(alive);
    try {
      const m = await this.matchKnown(tokenStream);
      if (m.line === null) return await this.speakLive(voiceId, m.stream, onStart, alive);
      return await this.speakLine(voiceId, m.line, onStart, alive);
    } finally {
      stopAlive();
      onStart?.();
    }
  }

  /** Whole texts that arrive as a token stream (the in-fiction fallback) but sit in the audio pack. */
  setKnownLines(lines: readonly string[]): void {
    this.known = lines;
  }

  // Reads the stream only while what it has said so far could still be a known line. A stream that is exactly
  // a known line returns that line (the pack plays it); any other returns the whole stream, nothing lost.
  // shortcut: matches after trim(), so a case or punctuation change means live synthesis; fine for one fixed line.
  private async matchKnown(tokenStream: AsyncIterable<string>): Promise<{ line: string; stream?: undefined } | { line: null; stream: AsyncIterable<string> }> {
    const it = tokenStream[Symbol.asyncIterator]();
    const held: string[] = [];
    let text = '';
    let ended = false;
    while (this.known.some((k) => k.startsWith(text.trim()))) {
      const n = await it.next();
      if (n.done) {
        ended = true;
        break;
      }
      held.push(n.value);
      text += n.value;
    }
    const hit = ended ? this.known.find((k) => k === text.trim()) : undefined;
    if (hit) return { line: hit };
    return {
      line: null,
      stream: (async function* () {
        yield* held;
        if (!ended) for (let n = await it.next(); !n.done; n = await it.next()) yield n.value;
      })(),
    };
  }

  private async speakLive(voiceId: string, tokenStream: AsyncIterable<string>, start?: () => void, alive?: () => void): Promise<void> {
    const onStart = once(start);
    const stopAlive = this.keepAlive(alive);
    try {
      await this.readyPromise;
      const id = String(this.nextId++);
      if (onStart) this.starts.set(id, onStart);
      if (alive) this.alives.set(id, alive);
      try {
        await this.speakOne(id, voiceId, tokenStream);
      } finally {
        this.starts.delete(id);
        this.alives.delete(id);
      }
    } finally {
      stopAlive();
      onStart?.(); // a no-op when it already fired; else the caller must not keep its text hidden
    }
  }

  // While queued sound is still playing the line is alive, even when no new chunk arrives (synthesis ran ahead of playback).
  // A dead worker plays nothing and sends nothing, so the watchdog still fires for it.
  private keepAlive(alive?: () => void): () => void {
    if (!alive) return () => {};
    const t = setInterval(() => {
      if (this.line.now !== undefined && this.playEnd > this.line.now) alive();
    }, ALIVE_MS);
    return () => clearInterval(t);
  }

  private async speakOne(id: string, voiceId: string, tokenStream: AsyncIterable<string>): Promise<void> {
    const done = new Promise<void>((resolve, reject) => this.pending.set(id, { resolve, reject }));
    done.catch(() => {});
    this.worker.postMessage({ type: 'speak', id, voiceId });
    try {
      for await (const text of tokenStream) this.worker.postMessage({ type: 'text', id, text });
    } catch (e) {
      this.worker.postMessage({ type: 'cancel', id });
      this.pending.delete(id);
      throw e;
    }
    this.worker.postMessage({ type: 'end', id });
    await done;
    await this.untilHeard();
  }

  // One whole authored line. A line in the audio pack plays from its file with no synthesis; a miss or any
  // pack failure speaks it live. Both end the same way: when the last sound has played (the turn lock waits on it).
  async speakLine(voiceId: string, text: string, start?: () => void, alive?: () => void): Promise<void> {
    const onStart = once(start);
    const pcm = (await this.pack?.get(voiceId, text).catch(() => null)) ?? null;
    if (this.disposed) return onStart?.(); // the page is closing: do not build a new telephone line
    if (!pcm) return this.speakLive(voiceId, (async function* () { yield text; })(), onStart, alive);
    this.chain = this.chain
      .then(async () => {
        const buf = this.line.process(pcm, PACK_SAMPLE_RATE);
        this.playEnd = await this.line.play(buf);
        this.later(this.playEnd - buf.duration, onStart);
      })
      .catch(() => {});
    const stopAlive = this.keepAlive(alive);
    try {
      await this.untilHeard();
    } finally {
      stopAlive();
      onStart?.();
    }
  }

  // Calls `fn` when the context clock reaches `startAt` (at once when the line has no clock).
  private later(startAt: number, fn?: () => void): void {
    if (!fn) return;
    const wait = this.line.now === undefined ? 0 : startAt - this.line.now;
    if (wait > 0) setTimeout(fn, wait * 1000);
    else fn();
  }

  private signalStart(id: string, startAt: number): void {
    const fn = this.starts.get(id);
    this.starts.delete(id);
    this.later(startAt, fn);
  }

  // Resolves when everything queued on the line has finished playing.
  private async untilHeard(): Promise<void> {
    await this.chain; // every chunk is queued on the line now
    const now = this.line.now;
    const left = this.playEnd > 0 && now !== undefined ? this.playEnd - now : 0;
    if (left > 0) await new Promise<void>((r) => setTimeout(r, left * 1000));
  }

  dispose(): void {
    this.disposed = true;
    this.worker.terminate();
  }
}
