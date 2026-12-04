import type { Contract } from '../core/parser/index.js';
import type { FactKey } from '../core/case/types.js';
import type { GenerateOpts } from './harness.js';

export type ClassifyResult = { factKey: FactKey; confidence: number } | null;

// main -> worker. `denylist` on generate is the contact-string denylist for the stream filter.
export type CastRequest =
  | { type: 'generate'; id: string; opts: GenerateOpts; denylist?: string[] }
  | { type: 'classify'; id: string; utterance: string; factKey: FactKey; contract: Contract }
  | { type: 'cancel'; id: string }
  | { type: 'dispose' };

// worker -> main
export type CastResponse =
  | { type: 'ready' }
  | { type: 'progress'; fraction: number }
  | { type: 'token'; id: string; token: string }
  | { type: 'done'; id: string }
  | { type: 'classified'; id: string; result: ClassifyResult }
  | { type: 'error'; id: string; message: string };

export interface WorkerDeps {
  generate(opts: GenerateOpts, denylist: string[], isCancelled: () => boolean): AsyncGenerator<string>;
  classify?(utterance: string, factKey: FactKey, contract: Contract): Promise<ClassifyResult>;
  dispose(): void;
}

const message = (e: unknown) => (e instanceof Error ? e.message : String(e));

// Pure request handler: the worker file only wires postMessage to this.
// generate and classify run one at a time (the ORT session cannot run twice at once).
// cancel and dispose take effect immediately.
export function createHandler(
  deps: WorkerDeps,
  post: (res: CastResponse) => void,
): (req: CastRequest) => Promise<void> {
  let tail: Promise<void> = Promise.resolve();
  const cancelled = new Set<string>();

  const runGenerate = async (req: Extract<CastRequest, { type: 'generate' }>): Promise<void> => {
    const isCancelled = () => cancelled.has(req.id);
    try {
      if (!isCancelled()) {
        for await (const token of deps.generate(req.opts, req.denylist ?? [], isCancelled)) {
          if (isCancelled()) break;
          post({ type: 'token', id: req.id, token });
        }
      }
      if (!isCancelled()) post({ type: 'done', id: req.id });
    } catch (e) {
      post({ type: 'error', id: req.id, message: message(e) });
    } finally {
      cancelled.delete(req.id);
    }
  };

  const runClassify = async (req: Extract<CastRequest, { type: 'classify' }>): Promise<void> => {
    // the d1 rung is task 7.6; until then no classifier is wired and the answer is null.
    try {
      const result = deps.classify ? await deps.classify(req.utterance, req.factKey, req.contract) : null;
      post({ type: 'classified', id: req.id, result });
    } catch (e) {
      post({ type: 'error', id: req.id, message: message(e) });
    }
  };

  return (req) => {
    if (req.type === 'dispose') {
      deps.dispose();
      return Promise.resolve();
    }
    if (req.type === 'cancel') {
      cancelled.add(req.id);
      return Promise.resolve();
    }
    const job = tail.then(() => (req.type === 'generate' ? runGenerate(req) : runClassify(req)));
    tail = job; // both run* functions catch everything, so the chain never rejects
    return job;
  };
}
