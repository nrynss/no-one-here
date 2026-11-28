// Speech input logic with no browser or model in it, so it can be tested. stt.worker.ts wires the real
// Silero VAD and Moonshine into SttPipeline and the shared ring buffer into pump().
// Audio privacy (R8.8): a clip exists only between start and end of speech. It is passed to the
// transcriber and dropped; only the text leaves the worker.
import type { RingReader } from '../shell/audio/ring.js';

export const VAD_WINDOW = 512; // samples at 16 kHz = 32 ms
const WINDOW_MS = 32;

// main -> worker
export type SttRequest =
  | { type: 'ring'; ring: SharedArrayBuffer } // start listening to this ring
  | { type: 'stop' }; // stop listening; any half-heard clip is dropped

// worker -> main
export type SttResponse =
  | { type: 'ready' }
  | { type: 'transcript'; text: string }
  | { type: 'error'; message: string };

export interface SttDeps {
  // Probability (0..1) that this 512-sample window is speech. Called in order; the model keeps its own state.
  speechProb(window: Float32Array): Promise<number>;
  resetVad(): void;
  transcribe(clip: Float32Array): Promise<string>;
}

export interface SegmenterOptions {
  startProb: number; // speech begins at or above this
  endProb: number; // below this counts as silence
  minSilenceMs: number; // this much silence ends the speech
  minSpeechMs: number; // shorter bursts (clicks, coughs) are dropped
  padMs: number; // audio kept from before the first speech window
  maxClipMs: number; // a clip is cut here even if the player keeps talking
}

export const DEFAULT_SEGMENTER: SegmenterOptions = {
  startProb: 0.5,
  endProb: 0.35,
  minSilenceMs: 600,
  minSpeechMs: 160,
  padMs: 160,
  maxClipMs: 15_000,
};

const windows = (ms: number) => Math.ceil(ms / WINDOW_MS);

// Turns a stream of (window, probability) into clips. push() returns a finished clip, or null.
export class Segmenter {
  private pre: Float32Array[] = []; // the last few silent windows
  private clip: Float32Array[] = [];
  private speaking = false;
  private silent = 0;
  private speech = 0;
  constructor(private readonly o: SegmenterOptions = DEFAULT_SEGMENTER) {}

  push(win: Float32Array, prob: number): Float32Array | null {
    if (!this.speaking) {
      if (prob >= this.o.startProb) {
        this.speaking = true;
        this.clip = [...this.pre, win];
        this.pre = [];
        this.silent = 0;
        this.speech = 1;
      } else {
        this.pre.push(win);
        if (this.pre.length > windows(this.o.padMs)) this.pre.shift();
      }
      return null;
    }
    this.clip.push(win);
    if (prob >= this.o.endProb) {
      this.silent = 0;
      this.speech++;
    } else this.silent++;
    if (this.silent >= windows(this.o.minSilenceMs) || this.clip.length >= windows(this.o.maxClipMs)) return this.finish();
    return null;
  }

  // Ends the current clip, or drops it when it was too short to be speech.
  private finish(): Float32Array | null {
    const long = this.speech >= windows(this.o.minSpeechMs);
    const parts = this.clip;
    this.reset();
    if (!long) return null;
    const out = new Float32Array(parts.length * VAD_WINDOW);
    parts.forEach((p, i) => out.set(p, i * VAD_WINDOW));
    return out;
  }

  // Forgets everything, including a clip in progress.
  reset(): void {
    this.pre = [];
    this.clip = [];
    this.speaking = false;
    this.silent = 0;
    this.speech = 0;
  }
}

export class SttPipeline {
  private readonly seg: Segmenter;
  private chain: Promise<void> = Promise.resolve();
  private epoch = 0;
  constructor(
    private readonly deps: SttDeps,
    private readonly post: (r: SttResponse) => void,
    segmenter: SegmenterOptions = DEFAULT_SEGMENTER,
  ) {
    this.seg = new Segmenter(segmenter);
  }

  // Feed windows in order. Resolves when this window has been fully handled (including transcription).
  push(win: Float32Array): Promise<void> {
    const epoch = this.epoch;
    this.chain = this.chain.then(() => this.step(win, epoch)).catch((e) => this.post({ type: 'error', message: msg(e) }));
    return this.chain;
  }

  private async step(win: Float32Array, epoch: number): Promise<void> {
    if (epoch !== this.epoch) return; // belongs to a listening session that has been stopped
    const clip = this.seg.push(win, await this.deps.speechProb(win));
    if (!clip) return;
    const text = (await this.deps.transcribe(clip)).trim();
    // `clip` goes out of scope here; nothing keeps it.
    if (epoch === this.epoch && text) this.post({ type: 'transcript', text });
  }

  // Stop listening: drop the clip in progress and the VAD's memory of it.
  stop(): void {
    this.epoch++;
    this.seg.reset();
    this.deps.resetVad();
  }
}

// Reads every full 512-sample window waiting in the ring into the pipeline. Returns how many.
export function pump(reader: RingReader, pipeline: SttPipeline): number {
  let n = 0;
  for (;;) {
    const win = new Float32Array(VAD_WINDOW);
    if (!reader.read(win)) return n;
    void pipeline.push(win);
    n++;
  }
}

const msg = (e: unknown) => (e instanceof Error ? e.message : String(e));
