import type { CastEngine, GenerateOpts } from './harness.js';

/** Scripted engine for tests. Each generate() call plays the next token array. */
export class MockCastEngine implements CastEngine {
  private next = 0;
  readonly calls: GenerateOpts[] = [];

  constructor(
    private readonly script: string[][],
    private readonly delayMs = 0,
  ) {}

  ready(): Promise<void> {
    return Promise.resolve();
  }

  async *generate(opts: GenerateOpts): AsyncGenerator<string> {
    this.calls.push(opts);
    const tokens = this.script[this.next++] ?? [];
    for (const token of tokens.slice(0, opts.maxTokens)) {
      if (this.delayMs > 0) await new Promise((r) => setTimeout(r, this.delayMs));
      yield token;
    }
  }

  dispose(): void {}
}
