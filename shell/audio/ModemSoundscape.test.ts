import { afterEach, describe, expect, it, vi } from 'vitest';
import { HANDSHAKE_SECONDS, HISS_FADE_AFTER, HISS_FADE_SECONDS, ModemSoundscape } from './ModemSoundscape.js';

// Fake context: records gain automation so the test can read the hiss bed's schedule.
function fakeCtx() {
  const gains: { value: number; calls: [string, number, number?][] }[] = [];
  const stops: number[] = [];
  const node = (extra: Record<string, unknown> = {}): any => {
    const self: any = { connect: (d: unknown) => d ?? self, disconnect() {}, start() {}, stop(w?: number) { stops.push(w ?? -1); }, ...extra };
    return self;
  };
  const ctx: any = {
    currentTime: 0,
    sampleRate: 1000,
    destination: node(),
    resume: async () => {},
    createBuffer: (_c: number, len: number) => ({ getChannelData: () => new Float32Array(len) }),
    createBufferSource: () => node({ buffer: null, loop: false }),
    createBiquadFilter: () => node({ type: '', frequency: { value: 0 } }),
    createOscillator: () => node({ type: 'sine', frequency: { value: 0, setValueAtTime() {}, linearRampToValueAtTime() {} } }),
    createGain: () => {
      const g = { value: 1, calls: [] as [string, number, number?][] };
      gains.push(g);
      return node({
        gain: {
          get value() { return g.value; },
          set value(v: number) { g.value = v; },
          setValueAtTime: (v: number, t: number) => g.calls.push(['set', v, t]),
          linearRampToValueAtTime: (v: number, t: number) => g.calls.push(['ramp', v, t]),
        },
      });
    },
  };
  return { ctx, gains, stops };
}

afterEach(() => vi.useRealTimers());

describe('ModemSoundscape hiss bed', () => {
  it('fades to 0 about 10 s after the handshake starts and ends the noise source there', () => {
    vi.useFakeTimers();
    const { ctx, gains, stops } = fakeCtx();
    const m = new ModemSoundscape(() => ctx);
    m.play();
    vi.advanceTimersByTime(HANDSHAKE_SECONDS * 1000 + 1);
    const ramps = gains.flatMap((g) => g.calls.filter((c) => c[0] === 'ramp' && c[1] === 0 && c[2]! > 0));
    // The hiss volume ramp and the LFO depth ramp both end at the same time.
    const end = HISS_FADE_AFTER + HISS_FADE_SECONDS;
    expect(ramps.length).toBeGreaterThanOrEqual(2);
    for (const r of ramps) expect(r[2]).toBeCloseTo(end, 6);
    expect(HANDSHAKE_SECONDS + HISS_FADE_AFTER).toBe(10);
    expect(HISS_FADE_SECONDS).toBe(2);
    expect(stops.filter((s) => s === end)).toHaveLength(2); // noise source and LFO
    m.stop();
  });
  it('stop() still halts everything', () => {
    vi.useFakeTimers();
    const { ctx } = fakeCtx();
    const m = new ModemSoundscape(() => ctx);
    m.play();
    m.stop();
    vi.advanceTimersByTime(10_000); // the timer was cleared: no hiss starts after stop
    expect(() => m.stop()).not.toThrow();
  });
});
