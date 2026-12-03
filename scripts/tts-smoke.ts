// Headed smoke run for task 8.5: real Chrome, real tts.worker (Kokoro on WASM), real TelephoneFilter.
//   pnpm tsx scripts/tts-smoke.ts [--weights <dir>] [--chrome <path>] [--no-line] [--case night-desk]
// It speaks one line per contact with tokens arriving slowly, then prints when the first sound came
// compared with when the last token came, and the peak level at the speakers. It cannot judge the
// voices; listen and tick the steps in scripts/eval-gate.ts. Every off-origin request (page or worker) is blocked and fails the run.
// Exit 0 when audio played with no off-origin request, 1 when silent or off-origin, 2 when it cannot run.
import { existsSync, readFileSync } from 'node:fs';
import { resolve, sep } from 'node:path';
import { Readable } from 'node:stream';
import { chromium } from 'playwright-core';
import { createServer } from 'vite';
import { generate } from '../core/case/generator.js';
import { guardOrigin } from './off-origin.js';

const args = process.argv.slice(2);
const opt = (n: string, d: string) => (args.indexOf(n) >= 0 ? (args[args.indexOf(n) + 1] ?? d) : d);
const WEIGHTS = resolve(opt('--weights', '.cache/weights'));
const chrome = opt('--chrome', process.env.EVAL_CHROME ?? chromium.executablePath());
if (!existsSync(chrome)) {
  console.error('no Chrome found (pass --chrome <path>)');
  process.exit(2);
}
const LINES: Record<string, string> = {
  ally: "oh thank god, someone finally logged in. relax mate, i'll wrap the case up this weekend. try nine seven one, then call me.",
  watcher: "don't trust the ledger. who am i? spectre. who are you? the group is 971.",
  gone: 'i was here. you know me. you read my posts.',
};
// --case night-desk speaks one line per desk contact (wren19, tally, lowtide). Digit-free, as the cards require.
const DESK_LINES: Record<string, string> = {
  ally: "oh, you're here. sorry. have a look at the fax. go on.",
  watcher: 'mail. there is a message from the desk. read the top of it.',
  gone: 'still here.',
};
const caseId = opt('--case', 'wakefield');
const graph = generate(0, caseId);
const lineFor = caseId === 'night-desk' ? DESK_LINES : LINES;
const TYPES: Record<string, string> = { '.json': 'application/json', '.mjs': 'text/javascript', '.wasm': 'application/wasm' };
const server = await createServer({
  root: resolve('scripts/eval'),
  configFile: false,
  logLevel: 'warn',
  server: { port: 0, host: '127.0.0.1', fs: { allow: [resolve('.')] } },
  optimizeDeps: { exclude: ['onnxruntime-web', '@huggingface/transformers'] },
  worker: { format: 'es' },
  plugins: [
    {
      name: 'weights',
      configureServer(s) {
        s.middlewares.use((req, res, next) => {
          // Cross-origin isolation, as the shipped site will have: it lets ORT run WASM on several threads.
          res.setHeader('Cross-Origin-Opener-Policy', 'same-origin');
          res.setHeader('Cross-Origin-Embedder-Policy', 'require-corp');
          const url = decodeURIComponent((req.url ?? '').split('?')[0]!);
          const file = url === '/manifest.json' ? resolve('public/manifest.json') : resolve(WEIGHTS, '.' + url);
          if (!file.startsWith(WEIGHTS + sep) && url !== '/manifest.json') return next();
          if (!existsSync(file) || !/\.(json|onnx|bin|mjs|wasm)$/.test(file)) return next();
          res.setHeader('Content-Type', TYPES[file.slice(file.lastIndexOf('.'))] ?? 'application/octet-stream');
          Readable.from(readFileSync(file)).pipe(res);
        });
      },
    },
  ],
});
await server.listen();
const port = (server.httpServer!.address() as { port: number }).port;
const browser = await chromium.launch({ executablePath: chrome, headless: false, args: ['--autoplay-policy=no-user-gesture-required'] });
try {
  const context = await browser.newContext();
  const offOrigin = await guardOrigin(context, `http://127.0.0.1:${port}`);
  const page = await context.newPage();
  page.on('response', (r) => (r.status() >= 400 || process.env.EVAL_TRACE ? console.error(`page: ${r.status()} ${r.url()}`) : undefined));
  page.on('pageerror', (e) => console.error('page error:', e.message));
  page.on('console', (m) => (m.type() === 'error' || process.env.EVAL_TRACE ? console.error('page:', m.text()) : undefined));
  await page.goto(`http://127.0.0.1:${port}/tts.html`);
  await page.waitForFunction(() => '__tts' in window);
  const lines = graph.contacts.filter((c) => lineFor[c.id]).map((c) => ({ voiceId: c.voiceId, text: lineFor[c.id]! }));
  const res = await page.evaluate(([c, l, line]) => (window as never as { __tts: { run: (...a: unknown[]) => Promise<unknown> } }).__tts.run(c, l, 150, line), [graph.contacts, lines, !args.includes('--no-line')] as const).catch((e: Error) => ({ error: e.message.split('\n')[0], peak: 0 }));
  console.log(JSON.stringify({ ...(res as object), offOrigin }, null, 2));
  if (offOrigin.length) console.error(`FAIL: off-origin requests (blocked): ${offOrigin.join(', ')}`);
  process.exitCode = (res as { peak: number }).peak > 0.01 && !offOrigin.length ? 0 : 1;
} finally {
  await browser.close();
  await server.close();
}
