import type { CastEngine, GenerateOpts } from './harness.js';
import type { CastRequest, CastResponse } from './protocol.js';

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
  private readonly readyPromise: Promise<void>;
  private nextId = 0;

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
    this.readyPromise.catch(() => {}); // surfaced to callers of ready()/generate()
    worker.onmessage = (e) => {
      const m = e.data;
      if (m.type === 'ready') resolve();
      else if (m.type === 'token') this.streams.get(m.id)?.push({ token: m.token });
      else if (m.type === 'done') this.streams.get(m.id)?.push({ done: true });
      else if (m.type === 'error') {
        if (m.id === '') reject(new Error(m.message)); // init failure
        else this.streams.get(m.id)?.push({ error: m.message });
      }
    };
  }

  ready(): Promise<void> {
    return this.readyPromise;
  }

  async *generate(opts: GenerateOpts): AsyncGenerator<string> {
    await this.readyPromise;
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

  dispose(): void {
    for (const stream of this.streams.values()) stream.push({ error: 'cast engine disposed' });
    this.worker.postMessage({ type: 'dispose' });
    this.worker.terminate();
  }
}
