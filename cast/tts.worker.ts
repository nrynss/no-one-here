/// <reference lib="webworker" />
// TTS worker: Kokoro-82M (q8) through kokoro-js on WASM. Weights come from the asset base (R2 in
// production), never from Hugging Face, and are checked against public/manifest.json.
// Pure logic lives in tts-protocol.ts, tts-assets.ts and voices.ts (unit tested). This file is the
// browser-only glue and is exercised by the manual smoke test in scripts/eval-gate.ts (task 8.5).
import { KokoroTTS, TextSplitterStream } from 'kokoro-js';
import type { Manifest } from './init.js';
import { createVerifiedFetch } from './tts-assets.js';
import { createTtsHandler, type Splitter, type TtsResponse } from './tts-protocol.js';

// Asset base URL: ?base=<url> on the worker URL, else the site root. Must end with a slash.
const base = new URL(self.location.href).searchParams.get('base') ?? '/';

function post(res: TtsResponse): void {
  if (res.type === 'audioChunk') self.postMessage(res, [res.pcm.buffer]);
  else self.postMessage(res);
}

async function init() {
  const manifest = (await (await fetch(`${base}manifest.json`)).json()) as Manifest;
  self.fetch = createVerifiedFetch(self.fetch.bind(self), base, manifest);
  // "kokoro" is only a name: the fetch above sends every hub URL for it to <base>models/kokoro/.
  const tts = await KokoroTTS.from_pretrained('kokoro', { dtype: 'q8', device: 'wasm' });

  const handle = createTtsHandler(
    {
      createSplitter: () => new TextSplitterStream(),
      async *stream(splitter: Splitter, voice: string) {
        // tts.stream voices each sentence as soon as the splitter completes it.
        for await (const chunk of tts.stream(splitter as TextSplitterStream, { voice: voice as never })) {
          yield chunk.audio.audio as Float32Array;
        }
      },
    },
    post,
  );
  self.onmessage = (e: MessageEvent) => void handle(e.data);
  post({ type: 'ready' });
}

// Messages that arrive while the model loads wait here, then replay in order.
const early: MessageEvent[] = [];
self.onmessage = (e: MessageEvent) => early.push(e);
init().then(
  () => early.forEach((e) => self.onmessage?.(e)),
  (e: unknown) => post({ type: 'error', id: '', message: e instanceof Error ? e.message : String(e) }),
);
