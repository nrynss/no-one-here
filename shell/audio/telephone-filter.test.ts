import { describe, expect, it } from 'vitest';
import { HISS_GAIN, TelephoneFilter, type AudioContextLike } from './TelephoneFilter.js';

// Fake Web Audio that records every source and the stop times scheduled on it.
function fakeCtx() {
  const sources: { loop: boolean; started: number | undefined; stops: (number | undefined)[] }[] = [];
  let n = 0;
  const node = (extra: Record<string, unknown> = {}): any => ({ id: n++, connect() {}, ...extra });
  const ctx: any = {
    currentTime: 1,
    state: 'running',
    destination: node(),
    async resume() {},
    createBuffer: (_c: number, length: number, rate: number) => {
      const data = new Float32Array(length);
      return { duration: length / rate, copyToChannel: (s: Float32Array) => data.set(s), getChannelData: () => data };
    },
    createBufferSource: () => {
      const rec = { loop: false, started: undefined as number | undefined, stops: [] as (number | undefined)[] };
      sources.push(rec);
      const s = node({ buffer: null, start(w?: number) { rec.started = w ?? ctx.currentTime; }, stop(w?: number) { rec.stops.push(w); } });
      Object.defineProperty(s, 'loop', { get: () => rec.loop, set: (v: boolean) => { rec.loop = v; } });
      return s;
    },
    createGain: () => node({ gain: { value: 1 } }),
    createBiquadFilter: () => node({ type: '', frequency: { value: 0 }, Q: { value: 0 } }),
    createDynamicsCompressor: () => node(),
  };
  return { ctx: ctx as AudioContextLike & { currentTime: number }, sources };
}
const hissOf = (s: ReturnType<typeof fakeCtx>['sources']) => s.filter((x) => x.loop);

describe('TelephoneFilter line hiss', () => {
  it('is quiet: gain is 0.01', () => {
    expect(HISS_GAIN).toBe(0.01);
  });
  it('has no hiss source before the first voice chunk', () => {
    const { ctx, sources } = fakeCtx();
    new TelephoneFilter(ctx);
    expect(hissOf(sources)).toHaveLength(0);
  });
  it('schedules the hiss to stop 0.3 s after the last chunk ends, moving the stop with each chunk', async () => {
    const { ctx, sources } = fakeCtx();
    const f = new TelephoneFilter(ctx);
    await f.play(f.process(new Float32Array(24000), 24000)); // 1 s, ends at 2
    expect(hissOf(sources)).toHaveLength(1);
    expect(hissOf(sources)[0]!.stops.at(-1)).toBeCloseTo(2.3, 6);
    await f.play(f.process(new Float32Array(12000), 24000)); // 0.5 s, ends at 2.5
    expect(hissOf(sources)).toHaveLength(1);
    expect(hissOf(sources)[0]!.stops.at(-1)).toBeCloseTo(2.8, 6);
  });
  it('starts a fresh hiss source for the next line once the old one has stopped', async () => {
    const { ctx, sources } = fakeCtx();
    const f = new TelephoneFilter(ctx);
    await f.play(f.process(new Float32Array(24000), 24000)); // hiss stops at 2.3
    ctx.currentTime = 10;
    await f.play(f.process(new Float32Array(24000), 24000));
    expect(hissOf(sources)).toHaveLength(2);
    expect(hissOf(sources)[1]!.stops.at(-1)).toBeCloseTo(11.3, 6);
  });
  it('close() still stops the hiss for dispose', async () => {
    const { ctx, sources } = fakeCtx();
    const f = new TelephoneFilter(ctx);
    await f.play(f.process(new Float32Array(24000), 24000));
    f.close();
    expect(hissOf(sources)[0]!.stops.at(-1)).toBeUndefined(); // stop() with no time = now
  });
});
