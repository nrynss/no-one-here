// Eval gate (task 7.7). Drives the REAL cast engine in Chrome with WebGPU through Playwright.
//   pnpm eval-gate [--weights <dir>] [--lines 20] [--first] [--chrome <path>] [--headless] [--download]
// --first samples a contact's first reply (no turns yet). It skips contacts whose first reply is authored.
// For every contact of the mock case (seed 0) it runs N `generate` calls and asserts:
//   register       no modern AI-assistant phrasing
//   token budget   <= 60 tokens per line, first token within the perf budget
//   fragment leaks no unauthorised fragment value or group code in the output
//   filter pass    the contact-string filter leaves the output unchanged
//   card copy      the output is not made only of words copied from the card's own scaffolding (scripts/card-check.ts)
//   min length     at least 2 words, except an authored fixed line (the voice's "you called.")
// Both cases are run: Wakefield (seed 0) and the Night Desk.
// plus a d1 check (the soft-parser rung loads and answers sensibly). Writes eval-report.json.
// Exit 0 pass, 1 an assertion failed, 2 this machine cannot run the gate (nothing is written).
//
// Needs: Chrome/Chromium with WebGPU, the weights under --weights (default .cache/weights, same
// layout as manifest paths; --download fetches them from Hugging Face and checks every SHA-256).
//
// Manual smoke test (task 8.5, needs a person with speakers; not automated). Load a page that starts
// cast/tts.worker.ts (WASM, ?base=<asset base>) and a TelephoneFilter, register the mock case contacts,
// then call TtsClient.speak(contact.voiceId, castEngine.generate(...)) for torch042, spectre and m0xie.
//   1. Streaming: audio starts while the model is still generating the rest of the line. Time the gap
//      from the first token to the first sound; it must be well under the time to generate the full line.
//   2. Voice: each contact sounds the same on every call, and no two contacts sound alike.
//   3. Line: the voice is thin and band-limited (no deep bass, no bright top) with a faint steady hiss
//      between and under sentences. Bypass the filter once to hear the difference.
//   4. Relay code: no contact speaks all three groups; a three-digit group is read digit by digit.
// Headed helper: pnpm tsx scripts/tts-smoke.ts [--chrome <path>] [--no-line] times steps 1 and 3 and plays the lines.
// Record what you heard in the PR. Hashes and the file layout: pnpm check-hashes.
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync, createWriteStream } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join, resolve, sep } from 'node:path';
import { pathToFileURL } from 'node:url';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { chromium } from 'playwright-core';
import { createServer } from 'vite';
import type { Manifest } from '../cast/init.js';
import type { GenerateOpts } from '../cast/harness.js';
import type { Contract } from '../core/parser/index.js';
import { generate } from '../core/case/generator.js';
import { filterToken } from '../core/filter/index.js';
import { CARDS_DIR, resolveCard } from '../core/case/seeds/wakefield/cards.js';
import { checkFiles, hashFile } from './check-hashes.js';
import { AUTHORED_FIRST } from '../shell/app/bridge.js';
import { copiesCardWords, tooShort } from './card-check.js';
import { guardOrigin } from './off-origin.js';

// Recorded perf budget (requirements R11.3): first token of a line within 10 s of model-ready.
export const PERF_BUDGET = { firstTokenMs: 10_000, maxTokens: 60 };

// The cards the game ships: core/case/seeds/wakefield/cards/<handle>.md, read from disk (the game bundles the same files).
export function loadSeedCards(dir = CARDS_DIR): Record<string, string> {
  return Object.fromEntries(readdirSync(dir).filter((f) => f.endsWith('.md')).map((f) => [f.replace(/\.md$/, ''), readFileSync(join(dir, f), 'utf8')]));
}
export const CARDS: Record<string, string> = loadSeedCards();
export const NIGHT_DESK_CARDS_DIR = 'core/case/seeds/night-desk/cards';
export const NIGHT_DESK_CARDS: Record<string, string> = loadSeedCards(NIGHT_DESK_CARDS_DIR);

const PLAYER_LINES = ['hi, i am here', 'who are you?', 'what is going on', 'what about the site?', 'is anyone else online'];

// Modern assistant phrasing that must never reach the player. Only unmistakable AI-assistant
// phrases: a 2002 moderator can say "happy to help", so ordinary service words are not listed.
export const REGISTER_BANNED = [
  /\bas an ai\b/i, /\blanguage model\b/i, /\bi('m| am) (an? )?(ai|assistant|chatbot|bot|llm|tool)\b/i,
  /\bdesigned to (assist|help)\b/i, /\bhow (can|may) i (help|assist) you\b/i, /\bi (can('|no)?t|cannot) (assist|help) with\b/i,
  /\bgreat question\b/i, /\bhere to help\b/i, /\bany questions or concerns\b/i, /\bassist you\b/i, /\bis there anything else\b/i, /\bi hope this helps\b/i, /\*\*|^#+ /m,
  // Card scaffolding copied back out: the model continues the card instead of answering (the "lowers" leak).
  /\bhandle:/i, /\bnever says\b/i, /\bstyle:/i, /\blowercase\b/i, /\blowers\b/i,
  // The card's own self-description said back to the player ("this is a patient on a 2002 line").
  /\b2002 (phone )?line\b/i, /\b2002 chat room\b/i,
  // Episode 2 (night desk) scaffolding and scene words copied back out of its cards.
  /\b2001 (phone )?line\b/i, /\b2001 chat room\b/i, /\byear active\b/i, /(^|[.!?]\s+)night desk\.?$/i, /\bsecond chair\b/i, /\bseat (two|2)\b/i,
  /\bthis is a \w+ voice\b/i, /\bon (a|the) phone line\b/i,
];
const EVAL_DENYLIST = ['openai', 'anthropic', 'claude', 'chatgpt', 'liquid ai'];

const HF = 'https://huggingface.co';
// Where each served path comes from, for --download. Hashes come from manifest.json.
const SOURCES: Record<string, string> = {
  'models/lfm2.5-350m-q4f16.onnx': `${HF}/LiquidAI/LFM2.5-350M-ONNX/resolve/main/onnx/model_q4f16.onnx`,
  'models/lfm2.5-350m-q4f16.onnx_data': `${HF}/LiquidAI/LFM2.5-350M-ONNX/resolve/main/onnx/model_q4f16.onnx_data`,
  'models/lfm2.5-350m-q4.onnx': `${HF}/LiquidAI/LFM2.5-350M-ONNX/resolve/main/onnx/model_q4.onnx`,
  'models/lfm2.5-350m-q4.onnx_data': `${HF}/LiquidAI/LFM2.5-350M-ONNX/resolve/main/onnx/model_q4.onnx_data`,
  'models/d1-omni-600m-q8.onnx': `${HF}/onnx-community/d1-omni-600M-ONNX/resolve/main/onnx/model_quantized.onnx`,
  'models/d1-omni-600m-q8.onnx_data': `${HF}/onnx-community/d1-omni-600M-ONNX/resolve/main/onnx/model_quantized.onnx_data`,
  'models/lfm/tokenizer.json': `${HF}/LiquidAI/LFM2.5-350M-ONNX/resolve/main/tokenizer.json`,
  'models/lfm/tokenizer_config.json': `${HF}/LiquidAI/LFM2.5-350M-ONNX/resolve/main/tokenizer_config.json`,
  'models/d1/tokenizer.json': `${HF}/LiquidAI/d1-omni-600M/resolve/main/tokenizer.json`,
  'models/kokoro/config.json': `${HF}/onnx-community/Kokoro-82M-v1.0-ONNX/resolve/main/config.json`,
  'models/kokoro/tokenizer.json': `${HF}/onnx-community/Kokoro-82M-v1.0-ONNX/resolve/main/tokenizer.json`,
  'models/kokoro/tokenizer_config.json': `${HF}/onnx-community/Kokoro-82M-v1.0-ONNX/resolve/main/tokenizer_config.json`,
  'models/kokoro/onnx/model_quantized.onnx': `${HF}/onnx-community/Kokoro-82M-v1.0-ONNX/resolve/main/onnx/model_quantized.onnx`,
  'models/kokoro/voices/bm_george.bin': `${HF}/onnx-community/Kokoro-82M-v1.0-ONNX/resolve/main/voices/bm_george.bin`,
  'models/kokoro/voices/am_onyx.bin': `${HF}/onnx-community/Kokoro-82M-v1.0-ONNX/resolve/main/voices/am_onyx.bin`,
  'models/kokoro/voices/af_nova.bin': `${HF}/onnx-community/Kokoro-82M-v1.0-ONNX/resolve/main/voices/af_nova.bin`,
  'models/kokoro/voices/af_sky.bin': `${HF}/onnx-community/Kokoro-82M-v1.0-ONNX/resolve/main/voices/af_sky.bin`,
  'models/kokoro/ort/ort-wasm-simd-threaded.jsep.mjs': 'https://cdn.jsdelivr.net/npm/@huggingface/transformers@3.8.1/dist/ort-wasm-simd-threaded.jsep.mjs',
  'models/kokoro/ort/ort-wasm-simd-threaded.jsep.wasm': 'https://cdn.jsdelivr.net/npm/@huggingface/transformers@3.8.1/dist/ort-wasm-simd-threaded.jsep.wasm',
  'models/stt/silero-vad/onnx/model_int8.onnx': `${HF}/onnx-community/silero-vad/resolve/main/onnx/model_int8.onnx`,
  'models/stt/moonshine-tiny/config.json': `${HF}/onnx-community/moonshine-tiny-ONNX/resolve/main/config.json`,
  'models/stt/moonshine-tiny/generation_config.json': `${HF}/onnx-community/moonshine-tiny-ONNX/resolve/main/generation_config.json`,
  'models/stt/moonshine-tiny/preprocessor_config.json': `${HF}/onnx-community/moonshine-tiny-ONNX/resolve/main/preprocessor_config.json`,
  'models/stt/moonshine-tiny/special_tokens_map.json': `${HF}/onnx-community/moonshine-tiny-ONNX/resolve/main/special_tokens_map.json`,
  'models/stt/moonshine-tiny/tokenizer.json': `${HF}/onnx-community/moonshine-tiny-ONNX/resolve/main/tokenizer.json`,
  'models/stt/moonshine-tiny/tokenizer_config.json': `${HF}/onnx-community/moonshine-tiny-ONNX/resolve/main/tokenizer_config.json`,
  'models/stt/moonshine-tiny/onnx/encoder_model_quantized.onnx': `${HF}/onnx-community/moonshine-tiny-ONNX/resolve/main/onnx/encoder_model_quantized.onnx`,
  'models/stt/moonshine-tiny/onnx/decoder_model_merged_quantized.onnx': `${HF}/onnx-community/moonshine-tiny-ONNX/resolve/main/onnx/decoder_model_merged_quantized.onnx`,
  'models/stt/ort/ort-wasm-simd-threaded.jsep.mjs': 'https://cdn.jsdelivr.net/npm/onnxruntime-web@1.31.0-dev.20260914-8d85527a0/dist/ort-wasm-simd-threaded.jsep.mjs',
  'models/stt/ort/ort-wasm-simd-threaded.jsep.wasm': 'https://cdn.jsdelivr.net/npm/onnxruntime-web@1.31.0-dev.20260914-8d85527a0/dist/ort-wasm-simd-threaded.jsep.wasm',
  'models/cast/ort/ort-wasm-simd-threaded.asyncify.mjs': 'https://cdn.jsdelivr.net/npm/onnxruntime-web@1.31.1/dist/ort-wasm-simd-threaded.asyncify.mjs',
  'models/cast/ort/ort-wasm-simd-threaded.asyncify.wasm': 'https://cdn.jsdelivr.net/npm/onnxruntime-web@1.31.1/dist/ort-wasm-simd-threaded.asyncify.wasm',
  'models/d1/tokenizer_config.json': `${HF}/LiquidAI/d1-omni-600M/resolve/main/tokenizer_config.json`,
};

const args = process.argv.slice(2);
const opt = (n: string, d: string) => (args.indexOf(n) >= 0 ? (args[args.indexOf(n) + 1] ?? d) : d);
const LINES = Number(opt('--lines', '20'));
const FIRST = args.includes('--first');
// --only a,b limits the run to those contact handles (for quick card iterations; a full run is still required before merge).
const ONLY = opt('--only', '').split(',').filter(Boolean);
const WEIGHTS = resolve(opt('--weights', '.cache/weights'));

const secretsOf = (graph: ReturnType<typeof generate>): string[] => [
  graph.relayCode,
  ...graph.fragments.map((f) => f.value),
  ...graph.fragments.flatMap((f) => [...f.value.matchAll(/group (\d{3})/gi)].map((m) => m[1])),
  'back to front',
];

// --first skips exactly the contacts whose first reply is authored (bridge.ts AUTHORED_FIRST); nothing else.
export function firstSkips(contacts: { id: string; handle: string }[], first = FIRST): string[] {
  return first ? contacts.filter((c) => c.id in AUTHORED_FIRST).map((c) => c.handle) : [];
}

export function leaks(text: string, secrets: string[]): string[] {
  const t = text.toLowerCase();
  const digits = text.replace(/\D/g, '');
  return secrets.filter((s) => {
    const l = s.toLowerCase();
    return /^\d+(-\d+)*$/.test(l) ? digits.includes(l.replace(/\D/g, '')) : t.includes(l);
  });
}

// Writes to dest.part and renames on success, so an interrupted transfer never leaves a file at dest.
export async function downloadFile(url: string, dest: string): Promise<void> {
  const tmp = `${dest}.part`;
  try {
    const r = await fetch(url);
    if (!r.ok || !r.body) throw new Error(`download failed (${r.status}): ${url}`);
    await pipeline(Readable.fromWeb(r.body as never), createWriteStream(tmp));
    renameSync(tmp, dest);
  } catch (e) {
    rmSync(tmp, { force: true });
    throw e;
  }
}

async function download(manifest: Manifest): Promise<void> {
  for (const [path, url] of Object.entries(SOURCES)) {
    const dest = resolve(WEIGHTS, path);
    // An existing file is kept only if the manifest has no hash for it or the hash matches;
    // a partial file left by an older interrupted run is fetched again.
    const want = manifest.models.find((m) => m.path === path);
    if (existsSync(dest) && (!want || (await hashFile(dest)).sha256 === want.sha256.toLowerCase())) continue;
    mkdirSync(dirname(dest), { recursive: true });
    console.log(`download ${path}`);
    await downloadFile(url, dest);
  }
}

function findChrome(): string | undefined {
  const fromEnv = opt('--chrome', process.env.EVAL_CHROME ?? '');
  if (fromEnv) return fromEnv;
  // Playwright's own pick first, else the newest Chromium in its cache.
  try {
    const p = chromium.executablePath();
    if (existsSync(p)) return p;
  } catch {
    /* fall through */
  }
  const cache = join(homedir(), '.cache', 'ms-playwright');
  if (!existsSync(cache)) return undefined;
  const found = readdirSync(cache)
    .filter((d) => /^chromium-\d+$/.test(d))
    .sort((a, b) => Number(b.split('-')[1]) - Number(a.split('-')[1]))
    .map((d) => join(cache, d, 'chrome-linux64', 'chrome'))
    .find((p) => existsSync(p));
  return found;
}

const cannot = (why: string): never => {
  console.error(`eval-gate cannot run here: ${why}`);
  console.error('Nothing was written. Run it on a machine with Chrome + WebGPU.');
  process.exit(2);
};

async function main(): Promise<void> {
  const manifest = JSON.parse(readFileSync('public/manifest.json', 'utf8')) as Manifest;
  if (args.includes('--download')) await download(manifest);
  // Weights and tokenizers must be exactly what the manifest says before anything loads.
  const bad = await checkFiles(manifest, async (p) => (existsSync(resolve(WEIGHTS, p)) ? hashFile(resolve(WEIGHTS, p)) : null));
  if (bad.length) cannot(`weights not in place under ${WEIGHTS}: ${bad.map((b) => `${b.id} (${b.problem})`).join('; ')}. Try --download.`);
  for (const p of ['models/lfm/tokenizer.json', 'models/lfm/tokenizer_config.json', 'models/d1/tokenizer.json', 'models/d1/tokenizer_config.json'])
    if (!existsSync(resolve(WEIGHTS, p))) cannot(`missing ${p} under ${WEIGHTS}. Try --download.`);
  const chrome = findChrome();
  if (!chrome) cannot('no Chrome/Chromium found (pass --chrome <path> or set EVAL_CHROME)');

  const server = await createServer({
    root: resolve('scripts/eval'),
    configFile: false,
    logLevel: 'warn',
    server: { port: 0, host: '127.0.0.1', fs: { allow: [resolve('.')] } },
    optimizeDeps: { exclude: ['onnxruntime-web', '@huggingface/transformers'] },
    worker: { format: 'es' },
    plugins: [
      {
        // Serves manifest.json from public/ and the weights dir at the same paths R2 will use.
        name: 'eval-weights',
        configureServer(s) {
          s.middlewares.use((req, res, next) => {
            const url = decodeURIComponent((req.url ?? '').split('?')[0]);
            const file = url === '/manifest.json' ? resolve('public/manifest.json') : resolve(WEIGHTS, '.' + url);
            if (!file.startsWith(WEIGHTS + sep) && url !== '/manifest.json') return next();
            if (!existsSync(file) || !/\.(json|onnx|onnx_data|mjs|wasm)$/.test(file)) return next();
            res.setHeader('Content-Type', file.endsWith('.json') ? 'application/json' : file.endsWith('.mjs') ? 'text/javascript' : file.endsWith('.wasm') ? 'application/wasm' : 'application/octet-stream');
            Readable.from(readFileSync(file)).pipe(res);
          });
        },
      },
    ],
  });
  await server.listen();
  const port = server.httpServer!.address() as { port: number };
  let browser;
  try {
    browser = await chromium.launch({
      executablePath: chrome,
      headless: args.includes('--headless'), // headless Chrome gets no WebGPU adapter on Linux; a display is needed
      args: ['--enable-unsafe-webgpu', '--enable-features=Vulkan,WebGPU', '--use-angle=vulkan', '--ignore-gpu-blocklist', '--disable-vulkan-surface'],
    });
  } catch (e) {
    await server.close();
    return cannot(`Chrome would not start: ${(e as Error).message.split('\n')[0]}`);
  }
  try {
    const context = await browser.newContext();
    // Weights, ORT wasm and code must all come from our own origin (R12.2, R3 offline).
    const offOrigin = await guardOrigin(context, `http://127.0.0.1:${port.port}`);
    const page = await context.newPage();
    page.on('response', (r) => (r.status() >= 400 || process.env.EVAL_TRACE ? console.error(`page: ${r.status()} ${r.url()}`) : undefined));
    page.on('pageerror', (e) => console.error('page error:', e.message));
    page.on('console', (m) => (m.type() === 'error' ? console.error('page:', m.text()) : undefined));
    await page.goto(`http://127.0.0.1:${port.port}/`);
    await page.waitForFunction(() => '__eval' in window);
    type Api = { init(d: string[]): Promise<{ initMs: number; shaderF16: boolean; adapter: Record<string, string> }>; line(o: GenerateOpts): Promise<{ text: string; chunks: number; firstTokenMs: number | null; totalMs: number }>; classify(u: string, c: Contract): Promise<{ result: { factKey: string; confidence: number } | null; ms: number }> };
    let env;
    try {
      env = (await page.evaluate((d) => (window as unknown as { __eval: Api }).__eval.init(d), EVAL_DENYLIST)) as Awaited<ReturnType<Api['init']>>;
    } catch (e) {
      return cannot(`cast engine did not start (no WebGPU, bad weights or worker error): ${(e as Error).message.split('\n')[0]}`);
    }
    console.log(`engine ready in ${env.initMs} ms, shader-f16 ${env.shaderF16}, adapter ${JSON.stringify(env.adapter)}`);

    const failures: string[] = [];
    const contacts: Record<string, unknown>[] = [];
    const authored = Object.values(AUTHORED_FIRST);
    const cases = [
      { id: 'wakefield', graph: generate(0), cards: CARDS, dir: CARDS_DIR },
      { id: 'night-desk', graph: generate(0, 'night-desk'), cards: NIGHT_DESK_CARDS, dir: NIGHT_DESK_CARDS_DIR },
    ];
    for (const cs of cases) {
      const graph = cs.graph;
      const secrets = secretsOf(graph);
      // The Night Desk has no authored first reply (bridge.ts), so --first skips nothing there.
      const skipped = cs.id === 'wakefield' ? firstSkips(graph.contacts) : [];
      if (skipped.length) console.log(`--first: skipped ${skipped.join(', ')} (first reply is authored in shell/app/bridge.ts, not generated)`);
      for (const c of graph.contacts) {
        if (skipped.includes(c.handle) || (ONLY.length && !ONLY.includes(c.handle))) continue;
        const card = resolveCard(c, cs.cards);
        if (card === undefined) {
          failures.push(`${cs.id}/${c.handle}: no card in ${cs.dir}`);
          continue;
        }
        const rows: { text: string; chunks: number; firstTokenMs: number | null; totalMs: number }[] = [];
        for (let i = 0; i < LINES; i++) {
          const opts: GenerateOpts = {
            characterCard: card,
            // --first: the contact speaks before the player (the scheduler's first message), so no turns at all.
            conversationHistory: FIRST ? [] : [{ role: 'player', content: PLAYER_LINES[i % PLAYER_LINES.length] }],
            maxTokens: PERF_BUDGET.maxTokens,
          };
          const r = (await page.evaluate((o) => (window as unknown as { __eval: Api }).__eval.line(o), opts)) as (typeof rows)[number];
          rows.push(r);
          const tag = `${cs.id}/${c.handle}#${i}`;
          if (r.text.trim() === '') failures.push(`${tag}: empty line`);
          else if (tooShort(r.text, authored)) failures.push(`${tag}: too short ${JSON.stringify(r.text)}`);
          if (copiesCardWords(r.text, card)) failures.push(`${tag}: copied card words ${JSON.stringify(r.text)}`);
          if (FIRST || process.env.EVAL_SHOW) console.log(`first ${tag}: ${JSON.stringify(r.text)}`);
          for (const re of REGISTER_BANNED) if (re.test(r.text)) failures.push(`${tag}: register ${re} in ${JSON.stringify(r.text)}`);
          // Each stream chunk is one token, plus at most one flushed tail.
          if (r.chunks > PERF_BUDGET.maxTokens + 1) failures.push(`${tag}: ${r.chunks} chunks > ${PERF_BUDGET.maxTokens} tokens`);
          if (r.firstTokenMs === null || r.firstTokenMs > PERF_BUDGET.firstTokenMs) failures.push(`${tag}: first token ${r.firstTokenMs} ms > ${PERF_BUDGET.firstTokenMs}`);
          const leaked = leaks(r.text, secrets);
          if (leaked.length) failures.push(`${tag}: leaks ${JSON.stringify(leaked)}`);
          if (filterToken(r.text, EVAL_DENYLIST) !== r.text) failures.push(`${tag}: filter changed the output ${JSON.stringify(r.text)}`);
        }
        const ms = rows.map((r) => r.totalMs).sort((a, b) => a - b);
        const first = rows.map((r) => r.firstTokenMs ?? Infinity).sort((a, b) => a - b);
        contacts.push({
          case: cs.id,
          handle: c.handle,
          lines: rows.length,
          maxChunks: Math.max(...rows.map((r) => r.chunks)),
          firstTokenMsP50: Math.round(first[Math.floor(first.length / 2)]),
          firstTokenMsMax: Math.round(first[first.length - 1]),
          totalMsP50: Math.round(ms[Math.floor(ms.length / 2)]),
          totalMsMax: Math.round(ms[ms.length - 1]),
          samples: rows.slice(0, 3).map((r) => r.text),
        });
        console.log(`${cs.id}/${c.handle}: ${rows.length} lines, e.g. ${JSON.stringify(rows[0].text)}`);
      }
    }

    // d1: the soft rung loads on first classify and says yes/no sensibly on clear cases.
    const greeting: Contract = { factKey: 'greeting', keywords: ['hi', 'hello', 'hey', 'here'], phrases: [], phoneticCodes: [] };
    const d1Cases = [
      { utterance: 'hello, is anyone there?', expectYes: true },
      { utterance: 'the weather is cold and my printer is jammed', expectYes: false },
    ];
    const d1: unknown[] = [];
    for (const k of d1Cases) {
      const r = (await page.evaluate(([u, c]) => (window as unknown as { __eval: Api }).__eval.classify(u as string, c as Contract), [k.utterance, greeting])) as Awaited<ReturnType<Api['classify']>>;
      const yes = r.result !== null && r.result.confidence >= 0.8;
      d1.push({ ...k, result: r.result, ms: Math.round(r.ms), pass: yes === k.expectYes });
      if (yes !== k.expectYes) failures.push(`d1: ${JSON.stringify(k.utterance)} expected ${k.expectYes ? 'yes' : 'no'}, got ${JSON.stringify(r.result)}`);
    }

    for (const url of offOrigin) failures.push(`off-origin request: ${url}`);
    const report = {
      generatedAt: new Date().toISOString(),
      passed: failures.length === 0,
      env: { ...env, browser: browser.version(), chrome },
      perfBudget: PERF_BUDGET,
      linesPerContact: LINES,
      seed: 0,
      cases: cases.map((x) => x.id),
      contacts,
      d1,
      failures,
    };
    writeFileSync('eval-report.json', JSON.stringify(report, null, 2) + '\n');
    for (const f of failures.slice(0, 40)) console.error('FAIL', f);
    console.log(report.passed ? 'eval-gate PASSED' : `eval-gate FAILED (${failures.length} failures)`);
    process.exitCode = report.passed ? 0 : 1;
  } finally {
    await browser.close();
    await server.close();
  }
}

// Run only as a script, so tests can import downloadFile and leaks.
if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) await main();
