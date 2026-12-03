// Renders the fixed contact lines (shell/app/audio-lines.ts) with the game's own TTS path and writes
//   <weights>/models/audio-pack/<key>.ulaw   (8-bit mu-law, 24 kHz mono; not committed, goes to R2)
//   public/audio-pack.json                   (committed: key, role, text, size and SHA-256 per file)
// Usage: pnpm audio-pack [--weights <dir>] [--add]   (default .cache/weights; needs the Kokoro files from the manifest)
// --add keeps the existing pack: lines already in public/audio-pack.json are skipped, so their files are never re-rendered
// or overwritten, and only the missing lines are added to the folder and the manifest.
// The same createTtsHandler runs here as in the browser (voice rewrite, sentence split, one voice per line),
// on onnxruntime-node instead of WASM. The telephone filter is applied at playback, not baked in.
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { KokoroTTS, TextSplitterStream, env } from 'kokoro-js';
import { createTtsHandler, type Splitter, type TtsResponse } from '../cast/tts-protocol.js';
import { mapKokoroUrl } from '../cast/tts-assets.js';
import { lineKey, PACK_SAMPLE_RATE, packManifestFor, ulawEncode, type PackManifest } from '../cast/audio-pack.js';
import { fixedLines } from '../shell/app/audio-lines.js';
import { generate } from '../core/case/generator.js';

const args = process.argv.slice(2);
const weights = resolve(args.includes('--weights') ? args[args.indexOf('--weights') + 1]! : '.cache/weights');
const dir = resolve(weights, 'models/audio-pack');
const caseId = args.includes('--case') ? args[args.indexOf('--case') + 1]! : 'wakefield';
if (caseId !== 'wakefield' && caseId !== 'night-desk') throw new Error(`unknown --case ${caseId}`);
const manifestFile = `public/${packManifestFor(caseId)}`;
const longNight = readFileSync(`core/case/seeds/${caseId}/endings/long-night.txt`, 'utf8').trim().replace(/\s*\n+\s*/g, ' ');

// kokoro-js asks Hugging Face for its files; answer from the local weights dir (same mapping as the worker).
const realFetch = globalThis.fetch;
globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
  const url = mapKokoroUrl(String(input instanceof Request ? input.url : input), 'http://local/');
  if (!url.startsWith('http://local/')) return realFetch(input, init);
  const file = resolve(weights, decodeURIComponent(url.slice('http://local/'.length).split('?')[0]!));
  return existsSync(file) ? new Response(readFileSync(file)) : new Response('missing', { status: 404 });
}) as typeof fetch;
Object.assign(env, { useFSCache: false, useBrowserCache: false }); // kokoro-js's env type is narrower than the real one

const tts = await KokoroTTS.from_pretrained('kokoro', { dtype: 'q8', device: 'cpu' });
const chunks = new Map<string, Float32Array[]>();
const done = new Map<string, () => void>();
const post = (r: TtsResponse): void => {
  if (r.type === 'audioChunk') chunks.get(r.id)!.push(r.pcm);
  else if (r.type === 'done') done.get(r.id)!();
  else if (r.type === 'error') throw new Error(r.message);
};
const handle = createTtsHandler(
  {
    createSplitter: () => new TextSplitterStream(),
    async *stream(splitter: Splitter, voice: string) {
      for await (const c of tts.stream(splitter as TextSplitterStream, { voice: voice as never })) yield c.audio.audio as Float32Array;
    },
  },
  post,
);
await handle({ type: 'contacts', contacts: generate(0, caseId).contacts });

const add = args.includes('--add');
if (!add) rmSync(dir, { recursive: true, force: true });
mkdirSync(dir, { recursive: true });
const manifest: PackManifest = add
  ? (JSON.parse(readFileSync(manifestFile, 'utf8')) as PackManifest)
  : { format: 'ulaw8', sampleRate: PACK_SAMPLE_RATE, models: [] };
// A line counts as present only when its manifest entry and its file both exist; a missing file is rendered again.
const have = new Set(manifest.models.filter((m) => existsSync(resolve(weights, m.path))).map((m) => m.id));
manifest.models = manifest.models.filter((m) => have.has(m.id) || !add);
let id = 0;
for (const l of fixedLines(longNight, caseId)) {
  if (have.has(await lineKey(l.voiceId, l.text))) continue;
  const rid = String(id++);
  chunks.set(rid, []);
  const finished = new Promise<void>((r) => done.set(rid, r));
  await handle({ type: 'speak', id: rid, voiceId: l.voiceId });
  await handle({ type: 'text', id: rid, text: l.text });
  await handle({ type: 'end', id: rid });
  await finished;
  const parts = chunks.get(rid)!;
  const pcm = new Float32Array(parts.reduce((n, p) => n + p.length, 0));
  parts.reduce((at, p) => (pcm.set(p, at), at + p.length), 0);
  const bytes = ulawEncode(pcm);
  const key = await lineKey(l.voiceId, l.text);
  writeFileSync(resolve(dir, `${key}.ulaw`), bytes);
  manifest.models.push({
    id: key,
    path: `models/audio-pack/${key}.ulaw`,
    sha256: createHash('sha256').update(bytes).digest('hex'),
    sizeBytes: bytes.length,
    role: l.role,
    voiceId: l.voiceId,
    text: l.text,
  });
  console.log(`${key} ${l.voiceId} ${(bytes.length / PACK_SAMPLE_RATE).toFixed(1)}s ${l.text}`);
}
manifest.models.sort((a, b) => (a.id < b.id ? -1 : 1));
writeFileSync(manifestFile, JSON.stringify(manifest, null, 2) + '\n');
const total = manifest.models.reduce((n, m) => n + m.sizeBytes, 0);
console.log(`\n${manifest.models.length} lines, ${total} bytes (${(total / 1024 / 1024).toFixed(2)} MiB) in ${dir}`);
