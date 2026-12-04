import type { CastEngine, GenerateOpts } from './harness.js';
import type { CastRequest, CastResponse, ClassifyResult } from './protocol.js';
import type { Contract } from '../core/parser/index.js';
import type { FactKey } from '../core/case/types.js';

// The slice of Worker this client needs, so tests can pass a fake.
export interface WorkerLike {
  postMessage(msg: CastRequest): void;
  onmessage: ((e: { data: CastResponse }) => void) | null;
  terminate(): void;
}

interface Stream {
  push(item: { token: string } | { done: true } | { error: string }): void;
}

export class CastClient implements CastEngine {
  private readonly streams = new Map<string, Stream>();
  private readonly classifies = new Map<string, { resolve(r: ClassifyResult): void; reject(e: Error): void }>();
  private readonly readyPromise: Promise<void>;
  private rejectReady!: (e: Error) => void;
  private disposed = false;
  private nextId = 0;
  onProgress?: (fraction: number) => void;

  constructor(
    private readonly worker: WorkerLike,
    private readonly denylist: string[] = [],
  ) {
    let resolve!: () => void;
    let reject!: (e: Error) => void;
    this.readyPromise = new Promise<void>((res, rej) => {
      resolve = res;
      reject = rej;
    });
    this.rejectReady = reject;
    this.readyPromise.catch(() => {}); // surfaced to callers of ready()/generate()
    worker.onmessage = (e) => {
      const m = e.data;
      if (m.type === 'ready') resolve();
      else if (m.type === 'progress') this.onProgress?.(m.fraction);
      else if (m.type === 'token') this.streams.get(m.id)?.push({ token: m.token });
      else if (m.type === 'done') this.streams.get(m.id)?.push({ done: true });
      else if (m.type === 'classified') this.classifies.get(m.id)?.resolve(m.result);
      else if (m.type === 'error') {
        if (m.id === '') reject(new Error(m.message)); // init failure
        else if (this.classifies.has(m.id)) this.classifies.get(m.id)!.reject(new Error(m.message));
        else this.streams.get(m.id)?.push({ error: m.message });
      }
    };
  }

  ready(): Promise<void> {
    return this.readyPromise;
  }

  private async whenReady(): Promise<void> {
    await this.readyPromise;
    if (this.disposed) throw new Error('cast engine disposed');
  }

  async *generate(opts: GenerateOpts): AsyncGenerator<string> {
    await this.whenReady();
    const id = String(this.nextId++);
    const queue: ({ token: string } | { done: true } | { error: string })[] = [];
    let wake: (() => void) | null = null;
    this.streams.set(id, {
      push: (item) => {
        queue.push(item);
        wake?.();
      },
    });
    this.worker.postMessage({ type: 'generate', id, opts, denylist: this.denylist });
    let finished = false;
    try {
      for (;;) {
        while (queue.length === 0) await new Promise<void>((r) => (wake = r));
        const item = queue.shift()!;
        if ('token' in item) yield item.token;
        else if ('error' in item) {
          finished = true;
          throw new Error(item.error);
        } else {
          finished = true;
          return;
        }
      }
    } finally {
      this.streams.delete(id);
      // Left early (break, return, throw) before done: tell the worker to stop.
      if (!finished) this.worker.postMessage({ type: 'cancel', id });
    }
  }

  // d1 soft-parser rung. The first call loads d1 in the worker, so it is slow.
  async classify(utterance: string, factKey: FactKey, contract: Contract): Promise<ClassifyResult> {
    await this.whenReady();
    const id = `c${this.nextId++}`;
    try {
      return await new Promise<ClassifyResult>((resolve, reject) => {
        this.classifies.set(id, { resolve, reject });
        this.worker.postMessage({ type: 'classify', id, utterance, factKey, contract });
      });
    } finally {
      this.classifies.delete(id);
    }
  }

  dispose(): void {
    this.disposed = true;
    this.rejectReady(new Error('cast engine disposed')); // wakes calls still waiting for ready; no-op once ready
    for (const c of this.classifies.values()) c.reject(new Error('cast engine disposed'));
    for (const stream of this.streams.values()) stream.push({ error: 'cast engine disposed' });
    this.worker.postMessage({ type: 'dispose' });
    this.worker.terminate();
  }
}
