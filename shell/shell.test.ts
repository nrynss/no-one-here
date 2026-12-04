import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { flushSync, mount, tick, unmount } from 'svelte';
import InstallerPane from './panels/InstallerPane.svelte';
import StatusBar from './StatusBar.svelte';
import App from './App.svelte';
import { detectOs, modemLabel, padLine, verifyExchange } from './panels/installer-steps.js';
import { HANDSHAKE, HANDSHAKE_SECONDS, ModemSoundscape, closeAudio, errorTone } from './audio/ModemSoundscape.js';

describe('installer steps', () => {
  it('maps user agents and connection types to fiction', () => {
    expect(detectOs('Mozilla Chrome Windows NT')).toBe('Windows 2000 Professional');
    expect(detectOs('Mozilla Chrome Macintosh')).toBe('Mac OS X 10.1.3');
    expect(detectOs('Firefox')).toBe('Windows 98 Second Edition');
    expect(modemLabel('3g')).toBe('33.6K V.34 detected');
    expect(modemLabel('slow-2g')).toBe('14.4K V.32bis detected');
    expect(modemLabel(undefined)).toBe('56K V.90 detected');
    expect(padLine('Checking modem')).toHaveLength(56);
  });

  it('bluffs on deny, on missing geolocation and on timeout, and names the city on grant', async () => {
    const lookup = async () => ({ city: 'Leeds', region: 'ENG', country: 'UK' });
    const deny = { getCurrentPosition: (_ok: unknown, no: () => void) => no() };
    const grant = { getCurrentPosition: (ok: (p: unknown) => void) => ok({ coords: { latitude: 53.8, longitude: -1.5 } }) };
    expect(await verifyExchange(deny as never, lookup)).toBeUndefined();
    expect(await verifyExchange(undefined, lookup)).toBeUndefined();
    expect(await verifyExchange(grant as never, lookup)).toBe('Leeds, UK');
    vi.useFakeTimers();
    const hang = verifyExchange({ getCurrentPosition: () => {} }, lookup);
    await vi.advanceTimersByTimeAsync(4001);
    expect(await hang).toBeUndefined();
    vi.useRealTimers();
  });
});

describe('InstallerPane', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('prints the steps then fires installer-complete on a keypress', async () => {
    const events: unknown[] = [];
    const c = mount(InstallerPane, { target: document.body, props: { onevent: (e: unknown) => events.push(e) } });
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'a' }));
    expect(events).toEqual([]); // no skip while running
    await vi.advanceTimersByTimeAsync(60_000);
    flushSync();
    const text = document.body.textContent ?? '';
    expect(text).toContain('Detecting operating system');
    expect(text).toContain('routing blind');
    expect(text).toContain('THE HUM — CLIENT v2.4.1 READY');
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'a' }));
    expect(events).toEqual([{ type: 'installer-complete' }]);
    unmount(c);
  });
});

describe('StatusBar', () => {
  it('shows the bar and percentage, then SYSTEM READY, then the session strip', async () => {
    vi.useFakeTimers();
    const c = mount(StatusBar, { target: document.body, props: { progress: 0.47, model: 'LFM2.5-350M' } });
    expect(document.body.textContent).toContain('restoring case files');
    expect(document.body.textContent).toContain('47%');
    unmount(c);
    const r = mount(StatusBar, { target: document.body, props: { ready: true } });
    await tick();
    expect(document.body.textContent).toContain('SYSTEM READY');
    await vi.advanceTimersByTimeAsync(1300);
    expect(document.body.textContent).toContain('CONNECTED — relay.thehum.invalid');
    unmount(r);
    vi.useRealTimers();
  });

  it('a closed case shows a settled line: no percent, no loading wording', () => {
    const c = mount(StatusBar, { target: document.body, props: { closed: true, progress: 0 } });
    flushSync();
    expect(document.body.textContent).toContain('archive open. case closed.');
    expect(document.body.textContent).not.toMatch(/restoring|%|loading/);
    unmount(c);
  });

  it('ticks the session clock by itself', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(100_000);
    document.body.innerHTML = '';
    const r = mount(StatusBar, { target: document.body, props: { ready: true, sessionStart: 100_000 } });
    await vi.advanceTimersByTimeAsync(1300);
    expect(document.body.textContent).toMatch(/SESSION: 00:00:0[0-1]/);
    await vi.advanceTimersByTimeAsync(5000);
    expect(document.body.textContent).toMatch(/SESSION: 00:00:0[5-7]/);
    unmount(r);
    vi.useRealTimers();
  });

  it('is one row (--row-h, 1.75rem) tall (shell-ux §8)', () => {
    // jsdom does not apply component CSS, so check the stylesheet source.
    expect(readFileSync('shell/StatusBar.svelte', 'utf8')).toMatch(/\.status\s*\{[^}]*height: var\(--row-h\)/);
  });
});

describe('App frame', () => {
  it('holds a named empty slot for each panel', () => {
    document.body.innerHTML = '';
    const c = mount(App, { target: document.body });
    for (const id of ['comms', 'inbox', 'dialer', 'archive', 'surveillance']) {
      expect(document.querySelector(`[data-slot="${id}"]`)).not.toBeNull();
    }
    unmount(c);
  });
});

function fakeCtx() {
  const stops: ReturnType<typeof vi.fn>[] = [];
  const node = () => ({ type: '', frequency: { setValueAtTime() {}, linearRampToValueAtTime() {}, value: 0 }, gain: { setValueAtTime() {}, linearRampToValueAtTime() {}, value: 0 }, connect: (n: unknown) => n, disconnect: vi.fn(), start: vi.fn(), stop: vi.fn() });
  const made: ReturnType<typeof node>[] = [];
  const track = () => {
    const n = node();
    made.push(n);
    stops.push(n.stop);
    return n;
  };
  const ctx = {
    state: 'suspended',
    currentTime: 0,
    sampleRate: 8000,
    destination: {},
    resume: vi.fn(),
    close: vi.fn(),
    createOscillator: vi.fn(track),
    createGain: vi.fn(track),
    createBuffer: () => ({ getChannelData: () => new Float32Array(16000) }),
    createBufferSource: vi.fn(track),
    createBiquadFilter: () => ({ frequency: {}, connect: (n: unknown) => n }),
  };
  return { ctx, made };
}

describe('ModemSoundscape', () => {
  it('starts the hiss after the handshake, and stop() stops, disconnects and clears the timer', () => {
    vi.useFakeTimers();
    const { ctx, made } = fakeCtx();
    const m = new ModemSoundscape(() => ctx as never);
    m.play();
    expect(ctx.createOscillator).toHaveBeenCalledTimes(HANDSHAKE.length);
    expect(ctx.createBufferSource).not.toHaveBeenCalled();
    vi.advanceTimersByTime(HANDSHAKE_SECONDS * 1000 + 100);
    expect(ctx.createBufferSource).toHaveBeenCalledTimes(1);
    const hiss = ctx.createBufferSource.mock.results[0]!.value;
    expect(hiss.start).toHaveBeenCalled();
    const master = made[0]!; // first node made is the master gain
    m.stop();
    expect(hiss.stop).toHaveBeenCalled();
    expect(master.disconnect).toHaveBeenCalled();
    for (const r of ctx.createOscillator.mock.results) expect(r.value.stop).toHaveBeenCalled();
    m.stop(); // safe twice
    vi.useRealTimers();
  });

  it('stop() before the hiss clears the timer so the hiss never starts', () => {
    vi.useFakeTimers();
    const { ctx } = fakeCtx();
    const m = new ModemSoundscape(() => ctx as never);
    m.play();
    m.stop();
    expect(vi.getTimerCount()).toBe(0);
    vi.advanceTimersByTime(10_000);
    expect(ctx.createBufferSource).not.toHaveBeenCalled();
    vi.useRealTimers();
  });
});

describe('errorTone', () => {
  it('reuses one resumed context across tones and closes it on closeAudio', () => {
    const { ctx } = fakeCtx();
    const make = vi.fn(() => ctx as never);
    errorTone(make);
    errorTone(make);
    expect(make).toHaveBeenCalledTimes(1);
    expect(ctx.resume).toHaveBeenCalled();
    expect(ctx.createOscillator).toHaveBeenCalledTimes(2);
    closeAudio();
    expect(ctx.close).toHaveBeenCalledTimes(1);
  });
});
