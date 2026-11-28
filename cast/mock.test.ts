import { describe, expect, it } from 'vitest';
import { MockCastEngine } from './mock.js';

const opts = { characterCard: 'c', conversationHistory: [], maxTokens: 60 };

async function collect(g: AsyncGenerator<string>): Promise<string[]> {
  const out: string[] = [];
  for await (const t of g) out.push(t);
  return out;
}

describe('MockCastEngine', () => {
  it('ready() resolves', async () => {
    await expect(new MockCastEngine([]).ready()).resolves.toBeUndefined();
  });

  it('yields scripted tokens in order, one script entry per call', async () => {
    const m = new MockCastEngine([['a', 'b', 'c'], ['x']]);
    expect(await collect(m.generate(opts))).toEqual(['a', 'b', 'c']);
    expect(await collect(m.generate(opts))).toEqual(['x']);
    expect(await collect(m.generate(opts))).toEqual([]);
  });

  it('generate() is an async generator', () => {
    const g = new MockCastEngine([['a']]).generate(opts);
    expect(typeof g[Symbol.asyncIterator]).toBe('function');
    expect(Object.prototype.toString.call(g)).toBe('[object AsyncGenerator]');
  });

  it('caps output at maxTokens', async () => {
    const m = new MockCastEngine([['a', 'b', 'c']]);
    expect(await collect(m.generate({ ...opts, maxTokens: 2 }))).toEqual(['a', 'b']);
  });

  it('honours the delay', async () => {
    const m = new MockCastEngine([['a', 'b']], 15);
    const t0 = Date.now();
    await collect(m.generate(opts));
    expect(Date.now() - t0).toBeGreaterThanOrEqual(25);
  });

  it('dispose() is a no-op', () => {
    expect(() => new MockCastEngine([]).dispose()).not.toThrow();
  });
});
