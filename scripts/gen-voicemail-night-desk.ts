// Episode 2 (Night Desk): synthesises public/artefacts/night-desk/voicemail-f2.mp3 offline.
//   pnpm tsx scripts/gen-voicemail-night-desk.ts [--weights <dir>]      (needs ffmpeg on PATH)
// Kokoro af_sky (q8) speaks the script phrase by phrase with fixed pauses, then ffmpeg builds:
//   speech, 9 s of open line (room tone only: no beep, no breath, nothing), then the machine beep.
// The same line as shell/audio/TelephoneFilter.ts is applied: band-pass 300-3400 Hz, a compressor and
// white noise at gain 0.03 across the whole file, so the open line is the hiss and nothing else.
// The weights are read from disk; Hugging Face URLs are mapped to files and nothing is fetched from the network.
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { resolve } from 'node:path';
import { KokoroTTS } from 'kokoro-js';

export const VOICEMAIL_SCRIPT = "desk... desk? ... it's me again. six... one... no. six... two... zero. ... is somebody in seat two?";
export const VOICE = 'af_sky';
export const OPEN_LINE_SECONDS = 9;
const OUT = 'public/artefacts/night-desk/voicemail-f2.mp3';
// Pause after each phrase, by the mark that ended it.
const PAUSE: Record<string, number> = { '...': 1.2, '?': 1.6, '.': 0.9 };

const i = process.argv.indexOf('--weights');
const WEIGHTS = resolve(i >= 0 ? process.argv[i + 1]! : '.cache/weights');
const KOKORO = resolve(WEIGHTS, 'models/kokoro');
if (!existsSync(KOKORO)) {
  console.error(`no Kokoro weights at ${KOKORO} (pass --weights <dir>)`);
  process.exit(2);
}

globalThis.fetch = (async (input: RequestInfo | URL) => {
  const url = String(input instanceof Request ? input.url : input);
  const m = /^https:\/\/huggingface\.co\/(?:kokoro\/resolve\/main|onnx-community\/Kokoro-82M-v1\.0-ONNX\/resolve\/main)\/(.+)$/.exec(url);
  if (m) {
    const file = resolve(KOKORO, m[1]!.split('?')[0]!);
    if (!file.startsWith(KOKORO) || !existsSync(file)) return new Response('', { status: 404 });
    return new Response(readFileSync(file));
  }
  throw new Error(`blocked network request: ${url}`);
}) as typeof fetch;

// "desk" "..." / "desk" "?" ... : a phrase and the mark that ends it.
const phrases = [...VOICEMAIL_SCRIPT.matchAll(/([^.?]+?)\s*(\.\.\.|\?|\.)\s*/g)].map((m) => ({ text: m[1]!.trim() + (m[2] === '?' ? '?' : '.'), pause: PAUSE[m[2]!]! }));

const tts = await KokoroTTS.from_pretrained('kokoro', { dtype: 'q8', device: 'cpu' });
let rate = 24000;
const parts: Float32Array[] = [];
for (const p of phrases) {
  const a = await tts.generate(p.text, { voice: VOICE });
  rate = a.sampling_rate;
  parts.push(a.audio as Float32Array, new Float32Array(Math.round(p.pause * rate)));
}
parts.pop(); // no trailing pause: the open line below is exactly OPEN_LINE_SECONDS
const pcm = new Float32Array(parts.reduce((n, p) => n + p.length, 0));
let at = 0;
for (const p of parts) {
  pcm.set(p, at);
  at += p.length;
}
const tmp = resolve(mkdtempSync(resolve(tmpdir(), 'voicemail-nd-')), 'raw.f32');
writeFileSync(tmp, Buffer.from(pcm.buffer, pcm.byteOffset, pcm.byteLength));
mkdirSync(resolve('public/artefacts/night-desk'), { recursive: true });
const centre = Math.sqrt(300 * 3400);
const graph = [
  `[0:a]highpass=f=300,lowpass=f=3400,aformat=sample_rates=24000:channel_layouts=mono,apad=pad_dur=${OPEN_LINE_SECONDS}[v]`,
  `sine=frequency=1000:duration=0.7:sample_rate=24000,volume=0.25,aformat=channel_layouts=mono[b]`,
  `[v][b]concat=n=2:v=0:a=1,apad=pad_dur=1[s]`,
  `anoisesrc=color=white:amplitude=0.03:sample_rate=24000:seed=2001,bandpass=f=${centre.toFixed(0)}:width_type=q:w=${(centre / 3100).toFixed(2)}[n]`,
  `[s][n]amix=inputs=2:duration=first:normalize=0,acompressor=threshold=-24dB:ratio=4,volume=9dB,alimiter=limit=0.9[o]`,
].join(';');
// Note: the open line is cut to exactly OPEN_LINE_SECONDS by apad on the speech track; the speech ends with its own pause.
execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'f32le', '-ar', String(rate), '-ac', '1', '-i', tmp, '-filter_complex', graph, '-map', '[o]', '-ac', '1', '-ar', '24000', '-codec:a', 'libmp3lame', '-b:a', '48k', resolve(OUT)]);
console.log(`wrote ${OUT}`);
