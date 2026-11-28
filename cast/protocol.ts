import type { Contract } from '../core/parser/index.js';
import type { FactKey } from '../core/case/types.js';
import type { GenerateOpts } from './harness.js';

export type ClassifyResult = { factKey: FactKey; confidence: number } | null;

// main -> worker. `denylist` on generate is the contact-string denylist for the stream filter.
export type CastRequest =
  | { type: 'generate'; id: string; opts: GenerateOpts; denylist?: string[] }
  | { type: 'classify'; id: string; utterance: string; factKey: FactKey; contract: Contract }
  | { type: 'dispose' };

// worker -> main
export type CastResponse =
  | { type: 'ready' }
  | { type: 'token'; id: string; token: string }
  | { type: 'done'; id: string }
  | { type: 'classified'; id: string; result: ClassifyResult }
  | { type: 'error'; id: string; message: string };

export interface WorkerDeps {
  generate(opts: GenerateOpts, denylist: string[]): AsyncGenerator<string>;
  classify?(utterance: string, factKey: FactKey, contract: Contract): Promise<ClassifyResult>;
  dispose(): void;
}

const message = (e: unknown) => (e instanceof Error ? e.message : String(e));

// Pure request handler: the worker file only wires postMessage to this.
export async function handleRequest(
  req: CastRequest,
  deps: WorkerDeps,
  post: (res: CastResponse) => void,
): Promise<void> {
  if (req.type === 'dispose') {
    deps.dispose();
    return;
  }
  if (req.type === 'generate') {
    try {
      for await (const token of deps.generate(req.opts, req.denylist ?? [])) {
        post({ type: 'token', id: req.id, token });
      }
      post({ type: 'done', id: req.id });
    } catch (e) {
      post({ type: 'error', id: req.id, message: message(e) });
    }
    return;
  }
  // classify: the d1 rung is task 7.6; until then no classifier is wired and the answer is null.
  try {
    const result = deps.classify ? await deps.classify(req.utterance, req.factKey, req.contract) : null;
    post({ type: 'classified', id: req.id, result });
  } catch (e) {
    post({ type: 'error', id: req.id, message: message(e) });
  }
}
