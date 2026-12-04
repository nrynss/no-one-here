import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { flushSync, mount, tick, unmount } from 'svelte';
import { generate } from '../../core/case/generator.js';
import { LANDING, NEXT_CASE_LABEL, caseWords, landingFor } from './landing-text.js';
import { SAVE_KEY, newSave } from '../app/session.js';
import { serialise } from '../../core/save/index.js';
import LandingPane from './LandingPane.svelte';

const all = JSON.stringify(LANDING);
const readme = readFileSync('README.md', 'utf8');

let c: ReturnType<typeof mount> | undefined;
afterEach(() => {
  if (c) unmount(c);
  c = undefined;
  document.body.innerHTML = '';
  localStorage.clear();
});

describe('LandingPane', () => {
  it('has the four sections, the numbered steps and the README link', () => {
    c = mount(LandingPane, { target: document.body });
    const text = document.body.textContent ?? '';
    for (const h of ['HOW TO PLAY', 'HONEST LIMITS', 'WAKEFIELD']) expect(text).toContain(h);
    expect(document.querySelectorAll('ol li')).toHaveLength(LANDING.steps.length);
    expect(LANDING.steps.length).toBeGreaterThanOrEqual(4);
    expect(LANDING.steps.length).toBeLessThanOrEqual(5);
    for (const w of ['INBOX', 'FAX', 'ARCHIVE', 'DIAL', '[ MIC ]', 'WebGPU', '0.9 GB', '30–60']) expect(text).toContain(w);
    const a = document.querySelector('a')!;
    expect(a.getAttribute('href')).toMatch(/^https:\/\/github\.com\/nrynss\/no-one-here/);
    expect(a.getAttribute('rel')).toContain('noopener');
  });

  it('START and Enter each call onstart once, and a click plus Enter still counts once', () => {
    let n = 0;
    c = mount(LandingPane, { target: document.body, props: { onstart: () => n++ } });
    (document.querySelector('button') as HTMLButtonElement).click();
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));
    flushSync();
    expect(n).toBe(1);
    unmount(c);
    document.body.innerHTML = '';
    n = 0;
    c = mount(LandingPane, { target: document.body, props: { onstart: () => n++ } });
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'a' }));
    expect(n).toBe(0); // only Enter starts
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));
    expect(n).toBe(1);
  });
});

describe('LandingPane Enter on a link', () => {
  it('Enter on the README link does not start the game; Enter on the page or START does', () => {
    let n = 0;
    c = mount(LandingPane, { target: document.body, props: { onstart: () => n++ } });
    const link = document.querySelector('a')!;
    link.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
    expect(n).toBe(0);
    document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
    expect(n).toBe(1);
  });
  it('Enter on the START button starts once', () => {
    let n = 0;
    c = mount(LandingPane, { target: document.body, props: { onstart: () => n++ } });
    flushSync();
    document.querySelector('button')!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
    expect(n).toBe(1);
  });
});

describe('landing text: premise, camera, size, hints', () => {
  it('opens on the premise, names the camera and the download, and points at the hint button', () => {
    expect(LANDING.intro.startsWith('The Hum is a fictional game from 2001.')).toBe(true);
    expect(LANDING.opening).toContain('Someone starts typing.');
    expect(LANDING.download).toMatch(/camera/i);
    expect(LANDING.download).toContain('0.9 GB');
    expect(LANDING.steps.join(' ')).toContain('[ NEED A HINT? ]');
    expect(LANDING.steps.join(' ')).not.toMatch(/each thing you find fills/i);
    c = mount(LandingPane, { target: document.body });
    const text = document.body.textContent ?? '';
    expect(text.indexOf('Someone starts typing')).toBeGreaterThan(-1);
    expect(text).toMatch(/camera/i);
    expect(readme).toMatch(/\| Camera \|[^\n]*third group/);
    expect(readme).toContain('NEED A HINT?');
  });
});

describe('landing text', () => {
  it('gives no clue: no relay digit group, no handle, no reveal words', () => {
    const g = generate(0);
    for (const part of g.relayCode.split('-')) expect(all).not.toContain(part);
    expect(all.replace(/2001|2000s|torch042|wren19/g, '')).not.toMatch(/\d{3}/); // no digit group at all, bar the years
    // Only the first contact is named (the owner's copy: "When torch042 writes in COMMS, reply").
    for (const ct of g.contacts.filter((x) => x.handle !== 'torch042')) expect(all.toLowerCase()).not.toContain(ct.handle.toLowerCase());
    expect(all).not.toMatch(/simulation|learning|inversion|the dead|ghost/i);
  });

  it('matches the README on size, browser and honesty', () => {
    expect(readme).toContain('About 0.9 GB');
    expect(readme).toContain('archive mode');
    expect(readme).toMatch(/Chrome or Edge/);
    expect(LANDING.honest).toContain('The code is written so that nothing you type, say or show leaves it');
    expect(readme).toContain('No automated check runs the whole game'); // so the landing must not promise more
    expect(LANDING.meta).toContain('Chrome or Edge');
    expect(readme).toContain('## Honest limits');
    expect(LANDING.readmeUrl.endsWith('#honest-limits')).toBe(true);
  });

  it('is plain: every sentence is short enough to read at a glance', () => {
    for (const s of [LANDING.intro, LANDING.opening, LANDING.download, LANDING.honest, ...LANDING.steps])
      for (const sentence of s.split(/(?<=[.!?])\s+/)) expect(sentence.split(/\s+/).length).toBeLessThanOrEqual(32);
  });
});

describe('landing in the App', () => {
  it('a new case shows the landing, not the installer; START shows the installer', async () => {
    const { default: App } = await import('../App.svelte');
    document.body.innerHTML = '';
    const app = mount(App, { target: document.body, props: { sleep: async () => {} } });
    await tick();
    expect(document.body.textContent).toContain('HOW TO PLAY');
    expect(document.querySelector('[aria-label="Client installer"]')).toBeNull();
    (document.querySelector('.landing button') as HTMLButtonElement).click();
    await tick();
    expect(document.body.textContent).not.toContain('HOW TO PLAY');
    expect(document.querySelector('[aria-label="Client installer"]')).not.toBeNull();
    unmount(app);
  });
});

describe('landing skip', () => {
  const boot = async () => {
    const { default: App } = await import('../App.svelte');
    document.body.innerHTML = '';
    const app = mount(App, { target: document.body, props: { sleep: async () => {}, engineFactory: () => ({ cast: { ready: async () => {}, async *generate() {}, dispose() {} }, tts: { ready: async () => {}, speak: async () => {}, setContacts() {} }, stt: { ready: async () => {}, enable: async () => {}, disable() {} }, dispose() {} }) as never } });
    await tick();
    return app;
  };
  it('a save still shows the landing, with the resume line, and starts nothing until START', async () => {
    const st = newSave(generate(0));
    st.currentBeat = 2;
    localStorage.setItem(SAVE_KEY, serialise(st));
    const made = vi.fn(() => null);
    const { default: App } = await import('../App.svelte');
    document.body.innerHTML = '';
    const app = mount(App, { target: document.body, props: { sleep: async () => {}, engineFactory: made } });
    await tick();
    expect(document.body.textContent).toContain('HOW TO PLAY');
    expect(document.querySelector('[data-testid="resume-line"]')?.textContent).toContain('START resumes it');
    expect(made).not.toHaveBeenCalled();
    (document.querySelector('.landing button') as HTMLButtonElement).click();
    await tick();
    expect(made).toHaveBeenCalledTimes(1);
    unmount(app);
  });
  it('closing the tab on the landing page writes no save', async () => {
    const app = await boot();
    const before = localStorage.getItem(SAVE_KEY);
    window.dispatchEvent(new Event('beforeunload'));
    expect(localStorage.getItem(SAVE_KEY)).toBe(before);
    expect(before).toBeNull();
    unmount(app);
  });
  it('after START a close does save', async () => {
    const app = await boot();
    (document.querySelector('.landing button') as HTMLButtonElement).click();
    await tick();
    window.dispatchEvent(new Event('beforeunload'));
    expect(localStorage.getItem(SAVE_KEY)).not.toBeNull();
    unmount(app);
  });
  it('a closed case (Long Night) skips the landing', async () => {
    localStorage.setItem('thehum:closed', '{"seed":0}');
    const app = await boot();
    expect(document.body.textContent).not.toContain('HOW TO PLAY');
    unmount(app);
  });
});

describe('landing: covered controls are inert', () => {
  it('menu, panels and dock are inert while the landing shows, and not after START', async () => {
    const { default: App } = await import('../App.svelte');
    document.body.innerHTML = '';
    const app = mount(App, { target: document.body, props: { sleep: async () => {} } });
    await tick();
    const covered = () => [...document.querySelectorAll('nav.menu, section.slot, .dock')];
    expect(covered().length).toBe(6);
    for (const el of covered()) expect((el as HTMLElement).inert).toBe(true);
    expect(document.querySelector('.landing')!.closest('[inert]')).toBeNull(); // the landing itself stays usable
    (document.querySelector('.landing button') as HTMLButtonElement).click();
    await tick();
    for (const el of covered()) expect((el as HTMLElement).inert).toBe(false);
    unmount(app);
  });
});

describe('landing house rules', () => {
  const src = readFileSync('shell/panels/LandingPane.svelte', 'utf8');
  it('uses no animation, no transition, no raw colour', () => {
    expect(src).not.toMatch(/@keyframes|animation:|transition:/);
    expect(src).not.toMatch(/#[0-9a-fA-F]{3,8}\b/);
  });
});

describe('landing: Night Desk, next case and notice', () => {
  const nd = landingFor('night-desk');
  it('defaults to Wakefield words and has no next-case button or notice', () => {
    expect(landingFor()).toBe(LANDING);
    c = mount(LandingPane, { target: document.body });
    expect(document.body.textContent).toContain('WAKEFIELD');
    expect(document.body.textContent).toContain('When torch042 writes in COMMS');
    expect(document.body.textContent).not.toContain('NIGHT DESK');
    expect(document.body.textContent).not.toContain(NEXT_CASE_LABEL);
    expect(document.querySelector('[data-testid="open-case-notice"]')).toBeNull();
  });
  it('Night Desk words name four groups and its own opening, and keep the house rules', () => {
    const t = JSON.stringify(nd);
    expect(nd.opening).toContain('volunteer hotline');
    expect(t).toContain('four groups of three');
    expect(t).not.toMatch(/nine|three groups|Open fax|Wakefield|WAKEFIELD|torch042/);
    expect(t.replace(/2001|2000s|torch042|wren19/g, '')).not.toMatch(/\d{3}/);
    for (const part of generate(0, 'night-desk').relayCode.split('-')) expect(t).not.toContain(part);
    for (const s of [nd.opening, ...nd.steps]) for (const x of s.split(/(?<=[.!?])\s+/)) expect(x.split(/\s+/).length).toBeLessThanOrEqual(32);
    c = mount(LandingPane, { target: document.body, props: { caseId: 'night-desk' } });
    expect(document.body.textContent).toContain('NIGHT DESK');
    expect(document.body.textContent).toContain('When wren19 writes in COMMS');
    expect(document.body.textContent).not.toContain('WAKEFIELD');
  });
  it('NEXT CASE shows when asked, fires once, and the notice text is exact', () => {
    let n = 0;
    c = mount(LandingPane, { target: document.body, props: { nextCase: true, openCaseNotice: true, onnextcase: () => n++ } });
    const b = [...document.querySelectorAll('button')].find((x) => x.textContent === NEXT_CASE_LABEL) as HTMLElement;
    b.click();
    b.click();
    expect(n).toBe(1);
    expect(document.querySelector('[data-testid="open-case-notice"]')?.textContent).toBe('a wakefield case is already open. close it first.');
  });
});

describe('landing: a refused NEXT CASE', () => {
  it('leaves START and Enter working when the parent refuses and the pane stays up', () => {
    let started = 0;
    let asked = 0;
    c = mount(LandingPane, { target: document.body, props: { nextCase: true, onstart: () => started++, onnextcase: () => (asked++, false) } });
    const next = [...document.querySelectorAll('button')].find((x) => x.textContent === NEXT_CASE_LABEL) as HTMLElement;
    next.click();
    expect(asked).toBe(1);
    (document.querySelector('.actions button') as HTMLButtonElement).click();
    expect(started).toBe(1);
  });
});

describe('landing: unknown case ids', () => {
  it('landingFor and caseWords give Wakefield for wakefield, an unknown id and nothing', () => {
    for (const id of ['wakefield', 'nope', '', undefined]) {
      expect(landingFor(id)).toBe(LANDING);
      expect(caseWords(id).contact).toBe('torch042');
      expect(caseWords(id).groups).toBe('three');
    }
    expect(caseWords('night-desk').contact).toBe('wren19');
  });
});

describe('landing v2: owner assets and layout', () => {
  const src = readFileSync('shell/panels/LandingPane.svelte', 'utf8');
  const copy = readFileSync('docs/landing-intro.txt', 'utf8');
  it('shows the splash behind the text and the wordmark as the title, with the title as its alt text', () => {
    c = mount(LandingPane, { target: document.body });
    const bg = document.querySelector('.landing > img.bg') as HTMLImageElement;
    expect(bg.getAttribute('src')).toBe('/landing/splash.webp');
    expect(bg.getAttribute('alt')).toBe(''); // decoration
    const mark = document.querySelector('h1 img') as HTMLImageElement;
    expect(mark.getAttribute('src')).toBe('/landing/wordmark.png');
    expect(mark.getAttribute('alt')).toBe('NO ONE HERE');
    for (const f of ['splash.webp', 'wordmark.png']) expect(readFileSync(`public/landing/${f}`).length).toBeGreaterThan(1000);
  });
  it('sits all text on a --panel-bg scrim, with no SVG, no raw colour, radius under 4px and only allowed fonts', () => {
    expect(src).toMatch(/\.window \{[^}]*background: color-mix\(in srgb, var\(--panel-bg\)/);
    expect(src).not.toMatch(/<svg|\.svg/i);
    expect(src).not.toMatch(/border-radius:\s*[4-9]|border-radius:\s*\d{2}/);
    for (const m of src.matchAll(/font(?:-family)?:[^;]*;/g)) expect(m[0]).toMatch(/VT323|Courier|Arial|Tahoma|Verdana|Fixedsys|monospace|inherit/);
  });
  it('uses the owner copy as written, with the opening picked by the case', () => {
    const squash = (x: string) => x.replace(/\s+/g, ' ');
    const file = squash(copy);
    for (const id of [undefined, 'night-desk']) {
      const t = landingFor(id);
      for (const line of [t.tagline, t.intro, t.opening, t.comms, t.meta, t.download]) expect(file).toContain(squash(line));
    }
    expect(landingFor().opening).not.toBe(landingFor('night-desk').opening);
  });
  it('puts START above the comms line, and the download and permission lines are on the page', () => {
    c = mount(LandingPane, { target: document.body });
    const text = document.body.textContent ?? '';
    expect(text.indexOf('[ START ]')).toBeLessThan(text.indexOf('When torch042 writes'));
    expect(text.indexOf('When torch042 writes')).toBeLessThan(text.indexOf('about 0.9 GB'));
    expect(text).toContain('decline microphone, camera, and location access');
  });
});
