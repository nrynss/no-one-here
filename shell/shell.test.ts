import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flushSync, mount, tick, unmount } from 'svelte';
import InstallerPane from './panels/InstallerPane.svelte';
import StatusBar from './StatusBar.svelte';
import App from './App.svelte';
import { detectOs, modemLabel, padLine, verifyExchange } from './panels/installer-steps.js';
import { HANDSHAKE, ModemSoundscape } from './audio/ModemSoundscape.js';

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

describe('ModemSoundscape', () => {
  it('schedules the handshake, then stops cleanly', () => {
    const osc = () => ({ type: '', frequency: { setValueAtTime() {}, linearRampToValueAtTime() {}, value: 0 }, connect: (n: unknown) => n, start() {}, stop() {} });
    const gain = () => ({ gain: { setValueAtTime() {}, value: 0 }, connect: (n: unknown) => n, disconnect() {} });
    const ctx = { currentTime: 0, sampleRate: 8000, destination: {}, resume() {}, createOscillator: vi.fn(osc), createGain: gain, createBuffer: () => ({ getChannelData: () => new Float32Array(16000) }), createBufferSource: () => ({ connect: (n: unknown) => n, start() {}, stop() {} }), createBiquadFilter: () => ({ frequency: {}, connect: (n: unknown) => n }) };
    const m = new ModemSoundscape(() => ctx as never);
    m.play();
    expect(ctx.createOscillator).toHaveBeenCalledTimes(HANDSHAKE.length);
    m.stop();
  });
});
