import { afterEach, describe, expect, it, vi } from 'vitest';
import { DeskRing, MAX_RINGS, RING_GAIN, RING_HZ, RING_OFF_S, RING_ON_S, ringSpanS } from './desk-ring.js';

// Same shape as fakeCtx() in shell/shell.test.ts: only setValueAtTime, start, stop, connect, disconnect.
function fakeCtx() {
  const gains: number[] = [];
  const oscs: { hz: number; start: ReturnType<typeof vi.fn>; stop: ReturnType<typeof vi.fn>; disconnect: ReturnType<typeof vi.fn>; type: string }[] = [];
  const ctx = {
    state: 'running' as const,
    currentTime: 0,
    destination: {},
    resume: vi.fn(),
    createGain: () => ({ gain: { setValueAtTime: (v: number) => void gains.push(v) }, connect: (n: unknown) => n, disconnect: vi.fn() }),
    createOscillator: () => {
      const o = { hz: 0, type: '', start: vi.fn(), stop: vi.fn(), disconnect: vi.fn(), connect: (n: unknown) => n, frequency: { setValueAtTime: (hz: number) => void (o.hz = hz) } };
      oscs.push(o);
      return o;
    },
  };
  return { ctx, gains, oscs };
}

afterEach(() => vi.useRealTimers());

describe('DeskRing (soft ring)', () => {
  it('rings two sine tones, 440 and 480 Hz, at a gain of at most 0.04', () => {
    const { ctx, gains, oscs } = fakeCtx();
    new DeskRing(() => ctx as never).play(1);
    expect(oscs.map((o) => o.hz)).toEqual([...RING_HZ]);
    expect(oscs.every((o) => o.type === 'sine' && o.start.mock.calls.length === 1)).toBe(true);
    expect(Math.max(...gains)).toBeLessThanOrEqual(0.04);
    expect(RING_GAIN).toBeLessThanOrEqual(0.04);
  });

  it('is 0.8 s on and 1.6 s off, and a span of one ring is its tone only', () => {
    expect(RING_ON_S).toBe(0.8);
    expect(RING_OFF_S).toBe(1.6);
    expect(ringSpanS(1)).toBeCloseTo(0.8);
    expect(ringSpanS(3)).toBeCloseTo(5.6);
  });

  it('never rings more than three times, however many are asked for', () => {
    const { ctx, gains } = fakeCtx();
    const ring = new DeskRing(() => ctx as never);
    ring.play(5);
    expect(MAX_RINGS).toBe(3);
    expect(ring.scheduled).toBe(3);
    expect(gains.filter((g) => g === RING_GAIN)).toHaveLength(3);
  });

  it('stop() stops and disconnects every tone, and is safe twice', () => {
    const { ctx, oscs } = fakeCtx();
    const ring = new DeskRing(() => ctx as never);
    ring.play(3);
    ring.stop();
    ring.stop();
    for (const o of oscs) {
      expect(o.stop.mock.calls.length).toBeGreaterThanOrEqual(2); // scheduled end, then the early stop
      expect(o.disconnect).toHaveBeenCalledTimes(1);
    }
  });

  it('stops itself when the page is hidden', () => {
    const { ctx, oscs } = fakeCtx();
    new DeskRing(() => ctx as never).play(3);
    Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'hidden' });
    document.dispatchEvent(new Event('visibilitychange'));
    Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'visible' });
    for (const o of oscs) expect(o.disconnect).toHaveBeenCalled();
  });

  it('cleans up after the last ring ends by itself', () => {
    vi.useFakeTimers();
    const { ctx, oscs } = fakeCtx();
    new DeskRing(() => ctx as never).play(1);
    vi.advanceTimersByTime(5000);
    for (const o of oscs) expect(o.disconnect).toHaveBeenCalled();
    expect(vi.getTimerCount()).toBe(0);
  });

  it('with no audio context it does nothing and does not throw', () => {
    const ring = new DeskRing(() => undefined);
    expect(() => ring.play(3)).not.toThrow();
    expect(() => ring.stop()).not.toThrow();
  });
});
