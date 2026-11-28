// Task 14.6: synthesises public/artefacts/wakefield/voicemail-f2.mp3 offline.
//   pnpm tsx scripts/gen-voicemail.ts [--weights <dir>]      (needs ffmpeg on PATH)
// Kokoro af_sky (q8, same weights as the browser worker) speaks the script, then ffmpeg applies the same
// line as shell/audio/TelephoneFilter.ts: band-pass 300-3400 Hz, a compressor, and white noise at gain 0.03.
// The weights are read from disk; Hugging Face URLs are mapped to files and nothing is fetched from the network.
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { resolve } from 'node:path';
import { KokoroTTS } from 'kokoro-js';

export const VOICEMAIL_SCRIPT = 'nine... seven... one... she is still on the line.';
export const VOICE = 'af_sky';
const OUT = 'public/artefacts/wakefield/voicemail-f2.mp3';

const i = process.argv.indexOf('--weights');
const WEIGHTS = resolve(i >= 0 ? process.argv[i + 1]! : '.cache/weights');
const KOKORO = resolve(WEIGHTS, 'models/kokoro');
if (!existsSync(KOKORO)) {
  console.error(`no Kokoro weights at ${KOKORO} (pass --weights <dir>)`);
  process.exit(2);
}

const realFetch = globalThis.fetch;
globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
  const url = String(input instanceof Request ? input.url : input);
  const m = /^https:\/\/huggingface\.co\/(?:kokoro\/resolve\/main|onnx-community\/Kokoro-82M-v1\.0-ONNX\/resolve\/main)\/(.+)$/.exec(url);
  if (m) {
    const file = resolve(KOKORO, m[1]!.split('?')[0]!);
    if (!file.startsWith(KOKORO) || !existsSync(file)) return new Response('', { status: 404 });
    return new Response(readFileSync(file));
  }
  throw new Error(`blocked network request: ${url}`);
}) as typeof fetch;
void realFetch;

const tts = await KokoroTTS.from_pretrained('kokoro', { dtype: 'q8', device: 'cpu' });
const audio = await tts.generate(VOICEMAIL_SCRIPT, { voice: VOICE });
const pcm = audio.audio as Float32Array;
const tmp = resolve(mkdtempSync(resolve(tmpdir(), 'voicemail-')), 'raw.f32');
writeFileSync(tmp, Buffer.from(pcm.buffer, pcm.byteOffset, pcm.byteLength));
mkdirSync(resolve('public/artefacts/wakefield'), { recursive: true });
const centre = Math.sqrt(300 * 3400);
const graph = [
  `[0:a]highpass=f=300,lowpass=f=3400,apad=pad_dur=2,aformat=sample_rates=24000[v]`,
  `anoisesrc=color=white:amplitude=0.03:sample_rate=24000:seed=2002,bandpass=f=${centre.toFixed(0)}:width_type=q:w=${(centre / 3100).toFixed(2)}[n]`,
  `[v][n]amix=inputs=2:duration=first:normalize=0,acompressor=threshold=-24dB:ratio=4,volume=9dB,alimiter=limit=0.9[o]`,
].join(';');
execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'f32le', '-ar', String(audio.sampling_rate), '-ac', '1', '-i', tmp, '-filter_complex', graph, '-map', '[o]', '-ac', '1', '-ar', '24000', '-codec:a', 'libmp3lame', '-b:a', '48k', resolve(OUT)]);
console.log(`wrote ${OUT}`);
