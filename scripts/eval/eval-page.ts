// Page the eval gate drives with Playwright. It owns the real cast worker (WebGPU) and exposes
// three calls on window.__eval. All judging happens in scripts/eval-gate.ts, not here.
import { CastClient, type WorkerLike } from '../../cast/cast-client';
import type { GenerateOpts } from '../../cast/harness';
import type { Contract } from '../../core/parser/index';

let client: CastClient | null = null;

export interface LineResult {
  text: string;
  chunks: number;
  firstTokenMs: number | null;
  totalMs: number;
}

const api = {
  async init(denylist: string[]) {
    const t0 = performance.now();
    const adapter = await navigator.gpu?.requestAdapter();
    if (!adapter) throw new Error('no WebGPU adapter in this browser');
    const worker = new Worker(new URL('../../cast/cast.worker.ts', import.meta.url), { type: 'module' });
    client = new CastClient(worker as unknown as WorkerLike, denylist);
    await client.ready();
    return {
      initMs: Math.round(performance.now() - t0),
      shaderF16: adapter.features.has('shader-f16'),
      adapter: (adapter as unknown as { info?: Record<string, string> }).info ?? {},
    };
  },
  async line(opts: GenerateOpts): Promise<LineResult> {
    if (!client) throw new Error('init first');
    const t0 = performance.now();
    let first: number | null = null;
    let text = '';
    let chunks = 0;
    for await (const t of client.generate(opts)) {
      first ??= performance.now() - t0;
      text += t;
      chunks++;
    }
    return { text, chunks, firstTokenMs: first, totalMs: performance.now() - t0 };
  },
  async classify(utterance: string, contract: Contract) {
    if (!client) throw new Error('init first');
    const t0 = performance.now();
    const result = await client.classify(utterance, contract.factKey, contract);
    return { result, ms: performance.now() - t0 };
  },
};

(window as unknown as { __eval: typeof api }).__eval = api;
