// AudioWorklet: takes the mic at the context's sample rate, resamples to 16 kHz, writes to the shared
// ring that stt.worker.ts reads. Nothing is kept here and nothing is posted back. Load it with
// `import url from '.../MicProcessor.worklet.ts?worker&url'` so Vite bundles its imports into one file.
import { MIC_PROCESSOR, Resampler, RingWriter, STT_RATE } from './ring';

// The AudioWorkletGlobalScope types are not in the DOM lib.
declare abstract class AudioWorkletProcessor {
  readonly port: MessagePort;
  constructor(options?: { processorOptions?: unknown });
  abstract process(inputs: Float32Array[][], outputs: Float32Array[][]): boolean;
}
declare function registerProcessor(name: string, ctor: new (options?: { processorOptions?: unknown }) => AudioWorkletProcessor): void;
declare const sampleRate: number;

if (typeof registerProcessor === 'function') {
  registerProcessor(
    MIC_PROCESSOR,
    class MicProcessor extends AudioWorkletProcessor {
      private readonly writer: RingWriter;
      private readonly resampler = new Resampler(sampleRate, STT_RATE);
      constructor(options?: { processorOptions?: unknown }) {
        super(options);
        this.writer = new RingWriter((options!.processorOptions as { ring: SharedArrayBuffer }).ring);
      }
      process(inputs: Float32Array[][]): boolean {
        const ch = inputs[0]?.[0];
        if (ch) this.writer.write(this.resampler.process(ch));
        return true;
      }
    },
  );
}
