// Headed smoke run for Group 9: real Chrome, real stt.worker (Silero VAD + Moonshine on WASM), real
// MicProcessor worklet, with a recorded clip played as the microphone.
//   pnpm tsx scripts/stt-smoke.ts --clip <16-bit wav> [--expect dial] [--wait 20000] [--weights <dir>] [--chrome <path>]
// Chrome plays the clip as the mic (--use-file-for-fake-audio-capture) and loops it. Every off-origin
// request (page or worker) is blocked and fails the run. Exit 0 when the expected word was heard with no
// off-origin request, 1 when not, 2 when it cannot run.
import { existsSync, readFileSync } from 'node:fs';
import { resolve, sep } from 'node:path';
import { Readable } from 'node:stream';
import { chromium } from 'playwright-core';
import { createServer } from 'vite';
import { guardOrigin } from './off-origin.js';

const args = process.argv.slice(2);
const opt = (n: string, d: string) => (args.indexOf(n) >= 0 ? (args[args.indexOf(n) + 1] ?? d) : d);
const WEIGHTS = resolve(opt('--weights', '.cache/weights'));
const chrome = opt('--chrome', process.env.EVAL_CHROME ?? chromium.executablePath());
const clip = opt('--clip', '');
const expectWord = opt('--expect', 'dial').toLowerCase();
if (!existsSync(chrome) || !clip || !existsSync(clip)) {
  console.error('needs --clip <wav> and a Chrome (pass --chrome <path>)');
  process.exit(2);
}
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
          // Cross-origin isolation, as the shipped site has it: SharedArrayBuffer (the mic ring) needs it.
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
const browser = await chromium.launch({
  executablePath: chrome,
  headless: false,
  args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', `--use-file-for-fake-audio-capture=${resolve(clip)}`],
});
try {
  const context = await browser.newContext({ permissions: ['microphone'] });
  const offOrigin = await guardOrigin(context, `http://127.0.0.1:${port}`);
  const page = await context.newPage();
  page.on('pageerror', (e) => console.error('page error:', e.message));
  page.on('console', (m) => (m.type() === 'error' || process.env.EVAL_TRACE ? console.error('page:', m.text()) : undefined));
  await page.goto(`http://127.0.0.1:${port}/stt.html`);
  await page.waitForFunction(() => '__stt' in window);
  console.log('isolated:', await page.evaluate(() => crossOriginIsolated));
  const res = (await page
    .evaluate((ms) => (window as never as { __stt: { run: (n: number) => Promise<unknown> } }).__stt.run(ms), Number(opt('--wait', '20000')))
    .catch((e: Error) => ({ error: e.message.split('\n')[0], heard: [] }))) as { heard: { text: string }[]; error?: string };
  console.log(JSON.stringify({ ...res, offOrigin }, null, 2));
  if (offOrigin.length) console.error(`FAIL: off-origin requests (blocked): ${offOrigin.join(', ')}`);
  const ok = res.heard.some((h) => h.text.toLowerCase().includes(expectWord)) && !offOrigin.length;
  process.exitCode = ok ? 0 : 1;
} finally {
  await browser.close();
  await server.close();
}
