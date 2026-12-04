import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { mount, unmount } from 'svelte';
import { MockCastEngine } from '../cast/mock.js';
import { LOCATION_PROMPT_WAIT_MS, LOCATION_TIMEOUT_MS, verifyExchange } from './panels/installer-steps.js';
import { LANDING } from './panels/landing-text.js';
import type { CastEngine } from '../cast/harness.js';
import type { Engines } from './app/engines.js';

const lookup = async () => ({ city: 'Leeds', country: 'UK' }) as never;
const here = { coords: { latitude: 53.8, longitude: -1.5 } };

describe('B2: the location check starts its clock after the permission box', () => {
  it('waits past the old 4 s while the box is open, then gives 4 s after it is answered', async () => {
    vi.useFakeTimers();
    let grant: (p: unknown) => void = () => {};
    const geo = { getCurrentPosition: (ok: (p: unknown) => void) => void (grant = ok) };
    const perm = { state: 'prompt', onchange: null as null | (() => void) };
    const perms = { query: async () => perm };
    let settled = false;
    const run = verifyExchange(geo as never, lookup, perms as never).then((v) => ((settled = true), v));
    await vi.advanceTimersByTimeAsync(LOCATION_TIMEOUT_MS + 2000); // the person is still reading the box
    expect(settled).toBe(false);
    perm.onchange?.(); // answered
    await vi.advanceTimersByTimeAsync(10);
    grant(here);
    expect(await run).toBe('Leeds, UK');
    vi.useRealTimers();
  });

  it('an answered box that never gives a position still ends after 4 s; an unanswered box ends at the cap', async () => {
    vi.useFakeTimers();
    const hang = { getCurrentPosition: () => {} };
    const answered = verifyExchange(hang as never, lookup, { query: async () => ({ state: 'granted', onchange: null }) } as never);
    await vi.advanceTimersByTimeAsync(LOCATION_TIMEOUT_MS + 1);
    expect(await answered).toBeUndefined();
    const open = verifyExchange(hang as never, lookup, { query: async () => ({ state: 'prompt', onchange: null }) } as never);
    await vi.advanceTimersByTimeAsync(LOCATION_PROMPT_WAIT_MS + 1);
    expect(await open).toBeUndefined();
    vi.useRealTimers();
  });
});

describe('B2: the download waits for START and says so', () => {
  it('the landing text names the download and ties it to the first start', () => {
    expect(LANDING.download).toMatch(/The first start can download about 0\.9 GB/);
  });

  let app: ReturnType<typeof mount> | undefined;
  afterEach(() => {
    if (app) unmount(app);
    app = undefined;
    document.body.innerHTML = '';
    localStorage.clear();
  });

  it('no worker is built on the landing page; START builds them; the bar follows the cast bytes', async () => {
    const cast: CastEngine = new MockCastEngine([["hi."]]);
    let release: () => void = () => {};
    cast.ready = () => new Promise<void>((r) => (release = r));
    const made = vi.fn(
      (): Engines => ({
        cast,
        tts: { ready: () => new Promise<void>(() => {}), speak: async () => {}, setContacts() {} },
        stt: { ready: () => new Promise<void>(() => {}), enable: async () => {}, disable() {} },
        dispose() {},
      }),
    );
    const { default: App } = await import('./App.svelte');
    app = mount(App, { target: document.body, props: { fadeMs: 0, sleep: async () => {}, engineFactory: made } });
    await new Promise((r) => setTimeout(r, 30));
    expect(document.querySelector('.landing')).toBeTruthy();
    expect(made).not.toHaveBeenCalled();
    (document.querySelector('.landing button') as HTMLButtonElement).click();
    await new Promise((r) => setTimeout(r, 30));
    expect(made).toHaveBeenCalledTimes(1);
    cast.onProgress?.(0.5);
    await new Promise((r) => setTimeout(r, 30));
    expect(document.querySelector('.status')?.textContent).toMatch(/voice 0\/3 50%/);
    expect(document.querySelector('.status')?.textContent).toMatch(/17%/); // half of the first third
    release();
  });
});

describe('B2: the dialer column keeps room for the camera only when the dock is in use', () => {
  it('has the dock class only when asked', async () => {
    const { default: Dialer } = await import('./panels/DialerPane.svelte');
    const digits = Array<string | null>(9).fill(null);
    const a = mount(Dialer, { target: document.body, props: { digits } });
    expect(document.querySelector('.dialer')?.classList.contains('dock')).toBe(false);
    unmount(a);
    document.body.innerHTML = '';
    const b = mount(Dialer, { target: document.body, props: { digits, dock: true } });
    expect(document.querySelector('.dialer')?.classList.contains('dock')).toBe(true);
    unmount(b);
    document.body.innerHTML = '';
  });
});

describe('B2: the new colours keep 4.5:1', () => {
  const css = readFileSync('shell/theme.css', 'utf8');
  const app = readFileSync('shell/App.svelte', 'utf8');
  const tok = (n: string) => new RegExp(`${n}:\\s*(#[0-9a-fA-F]{6})`).exec(css)![1]!;
  const lum = (h: string) => {
    const c = [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
    return 0.2126 * c[0]! + 0.7152 * c[1]! + 0.0722 * c[2]!;
  };
  const ratio = (a: string, b: string) => {
    const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x);
    return (hi! + 0.05) / (lo! + 0.05);
  };
  // Reads the colour and background a rule gives, so a change of token fails here.
  const rule = (sel: string) => {
    const m = new RegExp(`${sel.replace(/[.:()\-]/g, '\\$&')}[^{]*\\{([^}]*)\\}`).exec(app)!;
    const get = (p: string) => new RegExp(`(?:^|[\\s;])${p}:\\s*var\\((--[a-z-]+)\\)`).exec(m[1]!)![1]!;
    return { fg: get('color'), bg: get('background') };
  };
  it('menu hover and focus', () => {
    const r = rule('.menu button:hover:not(:disabled)');
    expect(r).toEqual({ fg: '--text', bg: '--panel-edge' }); // the reviewer's pair: the light text token
    expect(ratio(tok(r.fg), tok(r.bg))).toBeGreaterThanOrEqual(4.5);
  });
  it('the back-to-archive button, resting', () => {
    const r = rule('.again');
    expect(r).toEqual({ fg: '--text', bg: '--bg' });
    expect(ratio(tok(r.fg), tok(r.bg))).toBeGreaterThanOrEqual(4.5);
  });
});

describe('B2: review fixes', () => {
  let app: ReturnType<typeof mount> | undefined;
  afterEach(() => {
    if (app) unmount(app);
    app = undefined;
    document.body.innerHTML = '';
    localStorage.clear();
    vi.unstubAllGlobals();
  });
  const wait = () => new Promise((r) => setTimeout(r, 40));
  const resumed = async () => {
    const { generate } = await import('../core/case/generator.js');
    const { newSave, SAVE_KEY } = await import('./app/session.js');
    const { serialise } = await import('../core/save/index.js');
    const st = newSave(generate(0));
    st.currentBeat = 2;
    localStorage.setItem(SAVE_KEY, serialise(st));
    return { serialise, st };
  };
  const props = { fadeMs: 0, sleep: async () => {}, engineFactory: () => null };

  it('a bad file after a good one clears the replace prompt', async () => {
    const { serialise, st } = await resumed();
    const { default: App } = await import('./App.svelte');
    app = mount(App, { target: document.body, props });
    await wait();
    const input = document.querySelector('input[type=file]') as HTMLInputElement;
    const pick = async (text: string) => {
      Object.defineProperty(input, 'files', { value: [{ text: async () => text }], configurable: true });
      input.dispatchEvent(new Event('change', { bubbles: true }));
      await wait();
    };
    await pick(serialise(st));
    expect(document.body.textContent).toContain('Replace the game you are playing');
    await pick('not a save');
    expect(document.body.textContent).toContain('not a save file');
    expect(document.body.textContent).not.toContain('Replace the game you are playing');
  });

  it('the covered interface is inert while the narrow message shows, and comes back when wide', async () => {
    await resumed();
    let narrowNow = true;
    let fire: () => void = () => {};
    vi.stubGlobal('matchMedia', () => ({
      get matches() { return narrowNow; },
      addEventListener: (_: string, f: () => void) => (fire = f),
      removeEventListener() {},
    }));
    const { default: App } = await import('./App.svelte');
    app = mount(App, { target: document.body, props });
    await wait();
    (document.querySelector('.landing button') as HTMLButtonElement).click(); // a saved case waits on the landing page until START
    await wait();
    const menu = document.querySelector('.menu') as HTMLElement;
    const panels = document.querySelector('.panels') as HTMLElement;
    expect(menu.inert).toBe(true);
    expect(panels.inert).toBe(true);
    narrowNow = false;
    fire();
    await wait();
    expect(menu.inert).toBe(false);
    expect(panels.inert).toBe(false);
  });
});
