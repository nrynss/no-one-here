import type { SttRequest, SttResponse } from './stt-protocol.js';
import { createRingBuffer, MIC_PROCESSOR } from '../shell/audio/ring.js';

// The slice of Worker this client needs, so tests can pass a fake.
export interface SttWorkerLike {
  postMessage(msg: SttRequest): void;
  onmessage: ((e: { data: SttResponse }) => void) | null;
  terminate(): void;
}

// The browser pieces enable() uses. Tests pass fakes; stt-browser.ts-style callers pass the real ones.
export interface MicDeps {
  getUserMedia(c: MediaStreamConstraints): Promise<MediaStream>;
  createContext(): AudioContext;
  workletUrl: string; // MicProcessor.worklet.ts?worker&url
}

// What a transcript is sent to. GameCore fits: stt.onTranscript = routeToCore(core, ...).
export interface SubmitTarget<R> {
  submitAsync(input: string): Promise<R>;
}
export function routeToCore<R>(core: SubmitTarget<R>, onResult: (text: string, result: R) => void): (text: string) => void {
  // The same entry point typed input uses, so "dial" spoken is "dial" typed.
  return (text) => void core.submitAsync(text).then((r) => onResult(text, r));
}

// Main-thread wrapper around stt.worker.ts. The mic is off until enable(); audio goes mic -> worklet ->
// shared ring -> worker and nowhere else. Only transcript text comes back (R8.8).
export class SttClient {
  private readonly readyPromise: Promise<void>;
  private paused = false;
  private session: { stream: MediaStream; ctx: AudioContext; node: AudioWorkletNode; ring: ReturnType<typeof createRingBuffer> } | null = null;

  constructor(
    private readonly worker: SttWorkerLike,
    private readonly mic: MicDeps,
    private readonly onTranscript: (text: string) => void,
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
      else if (m.type === 'transcript') {
        if (!this.paused) this.onTranscript(m.text);
      }
      else reject(new Error(m.message));
    };
  }

  ready(): Promise<void> {
    return this.readyPromise;
  }

  get enabled(): boolean {
    return this.session !== null;
  }

  // Asks for the mic and starts listening. Rejects if the player says no (nothing is left running).
  async enable(): Promise<void> {
    if (this.session) return;
    await this.readyPromise;
    const stream = await this.mic.getUserMedia({ audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true } });
    const ctx = this.mic.createContext();
    try {
      await ctx.audioWorklet.addModule(this.mic.workletUrl);
      const ring = createRingBuffer();
      const node = new AudioWorkletNode(ctx, MIC_PROCESSOR, { processorOptions: { ring }, numberOfOutputs: 0 });
      ctx.createMediaStreamSource(stream).connect(node); // not connected to the speakers
      this.session = { stream, ctx, node, ring };
      this.worker.postMessage({ type: 'ring', ring });
    } catch (e) {
      stream.getTracks().forEach((t) => t.stop());
      void ctx.close();
      throw e;
    }
  }

  // Mic off. A half-heard sentence is dropped, not transcribed.
  disable(): void {
    const s = this.session;
    if (!s) return;
    this.session = null;
    s.node.disconnect();
    s.stream.getTracks().forEach((t) => t.stop());
    void s.ctx.close();
    this.worker.postMessage({ type: 'stop' });
  }

  // The mic stays on but nothing is heard: transcripts are dropped and a half-heard clip is cut.
  // Used while a contact talks, so the game never transcribes its own voice.
  pause(): void {
    this.paused = true;
    this.worker.postMessage({ type: 'stop' });
  }

  // 'stop' also stops the worker's reader, so a new 'ring' message restarts it, clean.
  resume(): void {
    if (!this.paused) return;
    this.paused = false;
    if (this.session) this.worker.postMessage({ type: 'ring', ring: this.session.ring });
  }

  dispose(): void {
    this.disable();
    this.worker.terminate();
  }
}
