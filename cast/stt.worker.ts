/// <reference lib="webworker" />
// STT worker: Silero VAD (int8) first, then Moonshine Tiny (q8 encoder and decoder), both through
// Transformers.js on WASM. Weights and ONNX Runtime files come from the asset base (R2 in production),
// never a CDN, and are checked against public/manifest.json. Posts { type: 'ready' } after both load.
// Pure logic is in stt-protocol.ts and stt-assets.ts (unit tested). This file is the browser-only glue,
// exercised by scripts/stt-smoke.ts.
import { AutoModel, Tensor, env, pipeline } from '@huggingface/transformers';
import { RingReader } from '../shell/audio/ring.js';
import { verifySha256, type Manifest } from './init.js';
import { createSttFetch, STT_MODELS_DIR, sttWasmPaths } from './stt-assets.js';
import { pump, SttPipeline, VAD_WINDOW, type SttRequest, type SttResponse } from './stt-protocol.js';


// Asset base URL: ?base=<url> on the worker URL, else the site root. Must end with a slash.
const base = new URL(self.location.href).searchParams.get('base') ?? '/';
const post = (r: SttResponse) => self.postMessage(r);

const SILERO_CONTEXT = 64; // Silero v5 reads the 64 samples before each window as context

async function init() {
  const manifest = (await (await fetch(`${base}manifest.json`)).json()) as Manifest;
  env.fetch = createSttFetch(self.fetch.bind(self), base, self.location.href, manifest, verifySha256);
  env.allowRemoteModels = false; // nothing from huggingface.co
  env.allowLocalModels = true;
  env.localModelPath = `${base}${STT_MODELS_DIR}`;
  env.backends.onnx.wasm!.wasmPaths = sttWasmPaths(base);

  // 1. Silero VAD, small and needed first.
  const vad = await AutoModel.from_pretrained('silero-vad', { config: { model_type: 'custom' } as never, dtype: 'int8', device: 'wasm' });
  const sr = new Tensor('int64', [16000n], []);
  let state = new Tensor('float32', new Float32Array(2 * 128), [2, 1, 128]);
  let context = new Float32Array(SILERO_CONTEXT);
  const resetVad = () => {
    state = new Tensor('float32', new Float32Array(2 * 128), [2, 1, 128]);
    context = new Float32Array(SILERO_CONTEXT);
  };
  const speechProb = async (win: Float32Array): Promise<number> => {
    const input = new Float32Array(SILERO_CONTEXT + VAD_WINDOW);
    input.set(context);
    input.set(win, SILERO_CONTEXT);
    context = win.slice(VAD_WINDOW - SILERO_CONTEXT);
    const out = (await vad({ input: new Tensor('float32', input, [1, input.length]), sr, state })) as { output: Tensor; stateN: Tensor };
    state = out.stateN;
    return (out.output.data as Float32Array)[0]!;
  };

  // 2. Moonshine Tiny (encoder and merged decoder).
  const asr = await pipeline('automatic-speech-recognition', 'moonshine-tiny', { dtype: 'q8', device: 'wasm' });
  const transcribe = async (clip: Float32Array): Promise<string> => {
    const out = (await asr(clip)) as { text: string } | { text: string }[];
    return (Array.isArray(out) ? out[0]?.text : out.text) ?? '';
  };

  const pipe = new SttPipeline({ speechProb, resetVad, transcribe }, post);
  let timer: ReturnType<typeof setInterval> | null = null;
  self.onmessage = (e: MessageEvent<SttRequest>) => {
    if (timer) clearInterval(timer);
    timer = null;
    if (e.data.type === 'ring') {
      const reader = new RingReader(e.data.ring);
      reader.clear();
      pipe.stop(); // a new session starts clean
      timer = setInterval(() => pump(reader, pipe), 32);
    } else pipe.stop();
  };
  post({ type: 'ready' });
}

// Messages that arrive while the models load wait here, then replay in order.
const early: MessageEvent[] = [];
self.onmessage = (e: MessageEvent) => early.push(e);
init().then(
  () => early.forEach((e) => self.onmessage?.(e)),
  (e: unknown) => post({ type: 'error', message: e instanceof Error ? e.message : String(e) }),
);
