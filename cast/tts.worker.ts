/// <reference lib="webworker" />
// TTS worker: Kokoro-82M (q8) through kokoro-js on WASM. Weights come from the asset base (R2 in
// production), never from Hugging Face, and are checked against public/manifest.json.
// Pure logic lives in tts-protocol.ts, tts-assets.ts and voices.ts (unit tested). This file is the
// browser-only glue and is exercised by the manual smoke test in scripts/eval-gate.ts (task 8.5).
import { KokoroTTS, TextSplitterStream, env } from 'kokoro-js';
import type { Manifest } from './init.js';
import { createVerifiedFetch, KOKORO_ORT_DIR, KOKORO_ORT_FILES } from './tts-assets.js';
import { createTtsHandler, warmUp, type Splitter, type TtsResponse } from './tts-protocol.js';

// Asset base URL: ?base=<url> on the worker URL, else the site root. Must end with a slash.
const base = new URL(self.location.href).searchParams.get('base') ?? '/';

function post(res: TtsResponse): void {
  if (res.type === 'audioChunk') self.postMessage(res, [res.pcm.buffer]);
  else self.postMessage(res);
}

async function init() {
  const manifest = (await (await fetch(`${base}manifest.json`)).json()) as Manifest;
  self.fetch = createVerifiedFetch(self.fetch.bind(self), base, manifest);
  // ONNX Runtime for Kokoro (the 1.22 build kokoro-js bundles; the cast worker's 1.31 does not fit) comes
  // from the asset base too, never a CDN. Both files are fetched and hash-checked first; ORT then loads
  // the same URLs (the loader by import(), so the browser cache serves the bytes just checked).
  const ort = `${base}${KOKORO_ORT_DIR}`;
  for (const f of KOKORO_ORT_FILES) await (await self.fetch(`${ort}${f}`)).arrayBuffer();
  env.wasmPaths = ort;
  // "kokoro" is only a name: the fetch above sends every hub URL for it to <base>models/kokoro/.
  const tts = await KokoroTTS.from_pretrained('kokoro', { dtype: 'q8', device: 'wasm' });

  const deps = {
    createSplitter: () => new TextSplitterStream(),
    async *stream(splitter: Splitter, voice: string) {
      // tts.stream voices each sentence as soon as the splitter completes it.
      for await (const chunk of tts.stream(splitter as TextSplitterStream, { voice: voice as never })) {
        yield chunk.audio.audio as Float32Array;
      }
    },
  };
  const handle = createTtsHandler(deps, post);
  // Ready is posted first. One throw-away synthesis then warms the session (the first real line took ~6 s cold);
  // requests wait for it, in order, and a failed warm-up is ignored. Nothing is played and no client lock is involved.
  const warm = warmUp(deps, 'bm_george').catch(() => {});
  self.onmessage = (e: MessageEvent) => void warm.then(() => handle(e.data));
  post({ type: 'ready' });
}

// Messages that arrive while the model loads wait here, then replay in order.
const early: MessageEvent[] = [];
self.onmessage = (e: MessageEvent) => early.push(e);
init().then(
  () => early.forEach((e) => self.onmessage?.(e)),
  (e: unknown) => post({ type: 'error', id: '', message: e instanceof Error ? e.message : String(e) }),
);
