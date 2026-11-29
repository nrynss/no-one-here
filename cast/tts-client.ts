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
  private disposed = false;
  private playEnd = 0; // context-clock time the last queued chunk ends
  private readonly starts = new Map<string, () => void>(); // per speak: called once, when its first sound starts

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
  async speak(voiceId: string, tokenStream: AsyncIterable<string>, start?: () => void): Promise<void> {
    const onStart = once(start);
    try {
      await this.readyPromise;
      const id = String(this.nextId++);
      if (onStart) this.starts.set(id, onStart);
      try {
        await this.speakOne(id, voiceId, tokenStream);
      } finally {
        this.starts.delete(id);
      }
    } finally {
      onStart?.(); // a no-op when it already fired; else the caller must not keep its text hidden
    }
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
  async speakLine(voiceId: string, text: string, start?: () => void): Promise<void> {
    const onStart = once(start);
    const pcm = (await this.pack?.get(voiceId, text).catch(() => null)) ?? null;
    if (this.disposed) return onStart?.(); // the page is closing: do not build a new telephone line
    if (!pcm) return this.speak(voiceId, (async function* () { yield text; })(), onStart);
    this.chain = this.chain
      .then(async () => {
        const buf = this.line.process(pcm, PACK_SAMPLE_RATE);
        this.playEnd = await this.line.play(buf);
        this.later(this.playEnd - buf.duration, onStart);
      })
      .catch(() => {});
    try {
      await this.untilHeard();
    } finally {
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
