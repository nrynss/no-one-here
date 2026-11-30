import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MAX_MS, STALL_MS, TurnLock, VOICE_MAX_MS } from './turn-lock.js';

describe('TurnLock', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('is busy while any hold is open; holds are counted', () => {
    const lock = new TurnLock();
    const seen: Array<[boolean, string | null]> = [];
    lock.onChange((b, h) => seen.push([b, h]));
    const a = lock.enter('torch042');
    const b = lock.enter('spectre');
    expect(lock.busy).toBe(true);
    a();
    expect(lock.busy).toBe(true); // second hold still open: no flicker between lines
    b();
    b(); // twice is harmless
    expect(lock.busy).toBe(false);
    expect(seen).toEqual([[true, 'torch042'], [true, 'spectre'], [false, null]]);
  });

  it('tells listeners when the newest hold changes, on enter and on drop, and not when nothing changed', () => {
    const lock = new TurnLock();
    const seen: Array<[boolean, string | null]> = [];
    lock.onChange((b, h) => seen.push([b, h]));
    const ally = lock.enter('torch042');
    const same = lock.enter('torch042'); // same talker: no news
    const watcher = lock.enter('spectre');
    watcher(); // back to the ally
    same();
    ally();
    expect(seen).toEqual([[true, 'torch042'], [true, 'spectre'], [true, 'torch042'], [false, null]]);
  });

  it('counts attempts per role', () => {
    const lock = new TurnLock();
    expect([lock.attempt('ally'), lock.attempt('ally'), lock.attempt('watcher'), lock.attempt('ally')]).toEqual([1, 2, 1, 3]);
  });

  it('releases a hold that stalls for 30 s, warns once, and touch() restarts the stall timer', () => {
    const warn = vi.fn();
    const lock = new TurnLock({ warn });
    const r = lock.enter('torch042');
    vi.advanceTimersByTime(STALL_MS - 1);
    r.touch();
    vi.advanceTimersByTime(STALL_MS - 1);
    expect(lock.busy).toBe(true);
    vi.advanceTimersByTime(1);
    expect(lock.busy).toBe(false);
    lock.enter('x');
    vi.advanceTimersByTime(STALL_MS);
    expect(warn).toHaveBeenCalledTimes(1);
  });

  it('releases at the 75 s cap even when touched all the time', () => {
    const lock = new TurnLock({ warn: () => {} });
    const r = lock.enter('torch042');
    for (let i = 0; i < 7; i++) {
      vi.advanceTimersByTime(10_000);
      r.touch();
    }
    expect(lock.busy).toBe(true); // 70 s in
    vi.advanceTimersByTime(MAX_MS - 70_000);
    expect(lock.busy).toBe(false);
  });

  it('dispose releases everything, notifies once, and later holds are no-ops', () => {
    const lock = new TurnLock();
    const cb = vi.fn();
    lock.onChange(cb);
    lock.enter('a');
    lock.enter('b');
    lock.dispose();
    expect(lock.busy).toBe(false);
    expect(cb).toHaveBeenLastCalledWith(false, null);
    lock.enter('c')();
    expect(lock.busy).toBe(false);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('a voice hold keeps the mic shut (voicing) but not the box (busy), and tells its own listeners', () => {
    const lock = new TurnLock();
    const busy = vi.fn();
    const voicing = vi.fn();
    lock.onChange(busy);
    lock.onVoice(voicing);
    const v = lock.enterVoice('torch042');
    expect(lock.busy).toBe(false);
    expect(lock.voicing).toBe(true);
    expect(busy).not.toHaveBeenCalled();
    expect(voicing).toHaveBeenCalledWith(true);
    const t = lock.enter('torch042');
    expect(lock.busy && lock.voicing).toBe(true);
    t();
    expect(lock.busy).toBe(false);
    expect(lock.voicing).toBe(true); // the voice plays on after the text hold ends
    v();
    v();
    expect(lock.voicing).toBe(false);
    expect(voicing).toHaveBeenLastCalledWith(false);
  });

  it('a voice that never ends is released after VOICE_MAX_MS, well before a text hold would be', () => {
    const warn = vi.fn();
    const lock = new TurnLock({ warn });
    lock.enterVoice('torch042');
    const text = lock.enter('spectre');
    vi.advanceTimersByTime(VOICE_MAX_MS + 1);
    expect(lock.voicing).toBe(false);
    expect(lock.busy).toBe(true); // the text hold is still within its own caps
    expect(VOICE_MAX_MS).toBeLessThan(STALL_MS);
    expect(warn).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(MAX_MS);
    text();
  });

  it('dispose also clears voice holds', () => {
    const lock = new TurnLock();
    lock.enterVoice('a');
    lock.dispose();
    expect(lock.voicing).toBe(false);
    lock.enterVoice('b')();
    expect(lock.voicing).toBe(false);
    expect(vi.getTimerCount()).toBe(0);
  });
});
