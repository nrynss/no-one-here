// Episode 2 slice W4: App wiring. The Night Desk final act through the real screen, case selection, NEXT CASE,
// the one cross-case line, and the installer and reading text per case. A mock model, a silent voice, no network.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flushSync, mount, tick, unmount } from 'svelte';
import { readFileSync } from 'node:fs';
import { MockCastEngine } from '../../cast/mock.js';
import { generate } from '../../core/case/generator.js';
import { serialise } from '../../core/save/index.js';
import { DONE_KEY } from '../../core/save/storage.js';
import { CLOSED_KEY, SAVE_KEY, newSave } from './session.js';
import type { Engines } from './engines.js';
import InstallerPane from '../panels/InstallerPane.svelte';
import { DESK_PHONE_STEP } from '../panels/installer-steps.js';
import { ND_CONTACTS, ND_EMAILS, ND_LOGS, NIGHT_DESK_DOSSIER } from '../reading/dossier-night-desk.js';
import { filterToken } from '../../core/filter';

const factory = () => (): Engines => ({
  cast: new MockCastEngine([['ok.'], ['ok.'], ['ok.'], ['ok.'], ['ok.'], ['ok.']]),
  tts: { ready: async () => {}, speak: async (_v, s) => { for await (const _ of s); }, setContacts() {} },
  stt: { ready: async () => {}, enable: async () => {}, disable() {} },
  dispose() {},
});
const settle = async (n = 20) => {
  for (let i = 0; i < n; i++) {
    await new Promise((r) => setTimeout(r, 5));
    await tick();
  }
};
const body = () => document.body.textContent ?? '';
const button = (label: string) => [...document.querySelectorAll('button')].find((b) => b.textContent?.includes(label)) as HTMLButtonElement | undefined;
const html = { headers: { 'content-type': 'text/html' } };

let app: ReturnType<typeof mount> | undefined;
const realFetch = globalThis.fetch;
beforeEach(() => localStorage.clear());
afterEach(() => {
  if (app) unmount(app);
  app = undefined;
  document.body.innerHTML = '';
  localStorage.clear();
  globalThis.fetch = realFetch;
  vi.useRealTimers();
});

/** A sleep that is instant, except for the long waits (4 s of case time or more), which the test releases. */
function heldSleep() {
  const holds: Array<() => void> = [];
  return {
    sleep: (ms: number) => (ms >= 4000 ? new Promise<void>((r) => holds.push(r)) : Promise.resolve()),
    release: () => holds.splice(0).forEach((r) => r()),
  };
}

async function bootDesk(props: Record<string, unknown> = {}) {
  globalThis.fetch = (async (url: unknown) => new Response(String(url).endsWith('.txt') ? 'From: wren19@thehum.invalid\nSubject: the rota\n\nit is on the page.' : '<html><body>page</body></html>', html)) as typeof fetch;
  const g = generate(0, 'night-desk');
  const st = newSave(g);
  st.currentBeat = 3;
  st.unlockedFragments = ['F1', 'F2', 'F3', 'F4'];
  st.shownFacts = ['beat:guided', 'greeting', 'found:F1', 'found:F2', 'found:F3'];
  localStorage.setItem(SAVE_KEY, serialise(st));
  const { default: App } = await import('../App.svelte');
  app = mount(App, { target: document.body, props: { fadeMs: 0, yourTurnMs: 100000, engineFactory: factory(), ...props } });
  await settle();
}
async function send(line: string) {
  const box = document.querySelector('textarea') as HTMLTextAreaElement;
  box.value = line;
  box.dispatchEvent(new Event('input', { bubbles: true }));
  flushSync();
  box.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
  await settle();
}
const dialButton = () => document.querySelector('button.dial') as HTMLButtonElement | null;
const status = () => document.querySelector('[data-testid="desk-status"]')?.textContent ?? '';

describe('Night Desk through the App', () => {
  it('reaches the close offer: report, silence, dial, ring-back, answer, reveal thread, last ring, [ CLOSE THE DESK ]', async () => {
    const t = heldSleep();
    await bootDesk({ sleep: t.sleep });
    expect(status()).toBe('DESK'); // no count before FA2
    await send('one five eight'); // the fourth group: the final act starts
    t.release(); // FA3: no more lines from the player
    await settle();
    expect(status()).toBe('DESK: 1 ON SHIFT');
    expect(document.querySelectorAll('[data-testid="slot"] .digit')).toHaveLength(12);
    dialButton()!.click(); // DIAL in the silence goes to FA5; the camera is not available here, so it is refused
    await settle();
    expect(dialButton()!.textContent).toBe('DIAL'); // the modem log never ran
    expect(document.querySelector('[data-testid="log"]')).toBeNull();
    expect(document.querySelector('.cam:not([hidden])')).toBeNull(); // no camera feed
    dialButton()!.click(); // the real DIAL: INCOMING first, then [ ANSWER ]
    await settle();
    expect(document.querySelector('[data-testid="incoming"]')?.textContent).toBe('INCOMING');
    expect(status()).toBe('INCOMING');
    button('[ ANSWER ]')!.click();
    await settle();
    // FA8: the last ring. INCOMING shows again, and there is no [ ANSWER ].
    expect(status()).toBe('INCOMING');
    expect(button('[ ANSWER ]')).toBeUndefined();
    expect(button('CLOSE THE DESK')).toBeUndefined();
    t.release();
    await settle();
    expect(status()).toBe('DESK: 1 ON SHIFT');
    expect(button('[ CLOSE THE DESK ]')).toBeTruthy();
    expect(document.querySelector('[data-testid="url-bar"]')?.textContent).toMatch(/night-desk\/reveal-thread\.html/); // FA7
    expect(JSON.parse(localStorage.getItem(SAVE_KEY)!).endingReached).toBe('unfinished');
  });

  it('closing the desk writes the desk marker, adds it to done, and shows the held line', async () => {
    const t = heldSleep();
    await bootDesk({ sleep: t.sleep });
    await send('one five eight');
    t.release();
    await settle();
    dialButton()!.click();
    await settle();
    dialButton()!.click();
    await settle();
    button('[ ANSWER ]')!.click();
    await settle();
    t.release();
    await settle();
    button('[ CLOSE THE DESK ]')!.click();
    await settle(10);
    expect(JSON.parse(localStorage.getItem(CLOSED_KEY)!)).toEqual({ seed: 0, caseId: 'night-desk' });
    expect(JSON.parse(localStorage.getItem(DONE_KEY)!)).toEqual(['night-desk']);
    expect(localStorage.getItem(SAVE_KEY)).toBeNull();
  });

  it('lowtide is not in the contact list at the start, and the Wakefield contacts are not either', async () => {
    await bootDesk({ sleep: async () => {} });
    const names = [...document.querySelectorAll('.contacts .handle')].map((e) => e.textContent);
    expect(names).toEqual(['wren19', 'tally']);
  });

  it('a Wakefield mount has no desk status and no desk wiring', async () => {
    const { default: App } = await import('../App.svelte');
    const st = newSave(generate(0));
    st.currentBeat = 3;
    st.shownFacts = ['beat:guided', 'greeting'];
    localStorage.setItem(SAVE_KEY, serialise(st));
    app = mount(App, { target: document.body, props: { fadeMs: 0, sleep: async () => {}, engineFactory: factory() } });
    await settle();
    expect(document.querySelector('[data-testid="desk-status"]')).toBeNull();
    expect(document.querySelectorAll('[data-testid="slot"]')).toHaveLength(9);
  });
});

describe('case selection and NEXT CASE', () => {
  it('the caseId prop starts episode 2 on its landing page', async () => {
    const { default: App } = await import('../App.svelte');
    app = mount(App, { target: document.body, props: { caseId: 'night-desk', sleep: async () => {} } });
    await settle();
    expect(body()).toContain('twelve digits');
    expect(document.querySelectorAll('[data-testid="slot"]')).toHaveLength(12);
  });

  it('?case=2 in the URL starts episode 2; ?case=1 and no case start Wakefield', async () => {
    const { default: App } = await import('../App.svelte');
    for (const [search, slots] of [['?case=2', 12], ['?case=night-desk', 12], ['?case=1', 9], ['', 9]] as const) {
      window.history.replaceState({}, '', `/${search}`);
      localStorage.clear();
      const a = mount(App, { target: document.body, props: { sleep: async () => {} } });
      await settle(2);
      expect(document.querySelectorAll('[data-testid="slot"]'), search).toHaveLength(slots);
      unmount(a);
      document.body.innerHTML = '';
    }
    window.history.replaceState({}, '', '/');
  });

  it('after Wakefield is done, the landing shows NEXT CASE and pressing it opens the desk page', async () => {
    localStorage.setItem(DONE_KEY, '["wakefield"]');
    const openCase = vi.fn();
    const { default: App } = await import('../App.svelte');
    app = mount(App, { target: document.body, props: { sleep: async () => {}, openCase } });
    await settle(2);
    button('NEXT CASE')!.click();
    await settle(2);
    expect(openCase).toHaveBeenCalledWith('night-desk');
  });

  it('NEXT CASE refused (a save is open) calls nothing and leaves the landing usable', async () => {
    localStorage.setItem(DONE_KEY, '["wakefield"]');
    const openCase = vi.fn();
    const { default: App } = await import('../App.svelte');
    app = mount(App, { target: document.body, props: { sleep: async () => {}, openCase } });
    await settle(2);
    localStorage.setItem(SAVE_KEY, serialise(newSave(generate(0)))); // a save appeared (another tab)
    button('NEXT CASE')!.click();
    await settle(2);
    expect(openCase).not.toHaveBeenCalled();
    button('NEXT CASE')!.click(); // pressing again is allowed: the refusal re-armed it
    expect(openCase).not.toHaveBeenCalled();
    expect(button('START')).toBeTruthy();
  });

  it('no NEXT CASE before Wakefield is done', async () => {
    const { default: App } = await import('../App.svelte');
    app = mount(App, { target: document.body, props: { sleep: async () => {} } });
    await settle(2);
    expect(button('NEXT CASE')).toBeUndefined();
  });

  it('a Long Night return keeps the landing skipped (Wakefield) and offers NEXT CASE in the menu', async () => {
    localStorage.setItem(CLOSED_KEY, '{"seed":0}');
    const openCase = vi.fn();
    const { default: App } = await import('../App.svelte');
    app = mount(App, { target: document.body, props: { sleep: async () => {}, openCase } });
    await settle(2);
    expect(body()).not.toContain('HOW TO PLAY');
    button('NEXT CASE')!.click();
    expect(openCase).toHaveBeenCalledWith('night-desk');
  });

  it('an open Wakefield save with ?case=2 shows the one-line notice and resumes Wakefield', async () => {
    localStorage.setItem(SAVE_KEY, serialise(newSave(generate(0))));
    const { default: App } = await import('../App.svelte');
    app = mount(App, { target: document.body, props: { caseId: 'night-desk', sleep: async () => {}, engineFactory: factory() } });
    await settle(2);
    expect(document.querySelector('[data-testid="open-case-notice"]')?.textContent).toBe('a wakefield case is already open. close it first.');
  });
});

describe('there is another desk.', () => {
  const finish = async () => {
    const t = heldSleep();
    await bootDesk({ sleep: t.sleep });
    await send('one five eight');
    t.release();
    await settle();
    dialButton()!.click();
    await settle();
    dialButton()!.click();
    await settle();
    button('[ ANSWER ]')!.click();
    await settle();
    t.release();
    await settle();
    button('[ CLOSE THE DESK ]')!.click();
    await settle(5); // dimmed, then the held line (4 s of case time, held here)
  };
  it('follows the held line when Wakefield is done', async () => {
    localStorage.setItem(DONE_KEY, '["wakefield"]');
    await finish();
    expect(document.querySelector('.ending[data-ending="held"]')?.textContent ?? '').toMatch(/seat two is still warm\.\s*there is another desk\./);
  });
  it('is not shown when Wakefield is not done', async () => {
    await finish();
    expect(body()).not.toContain('there is another desk.');
    expect(document.querySelector('.ending[data-ending="held"]')?.textContent ?? '').toContain('seat two is still warm.');
  });
  it('the held line stands alone in Wakefield', async () => {
    const t = heldSleep();
    const { default: App } = await import('../App.svelte');
    localStorage.setItem(DONE_KEY, '["wakefield"]');
    const st = newSave(generate(0));
    st.currentBeat = 5;
    st.endingReached = 'unfinished';
    localStorage.setItem(SAVE_KEY, serialise(st));
    app = mount(App, { target: document.body, props: { sleep: t.sleep, engineFactory: factory() } });
    await settle();
    button('[ close the case ]')!.click();
    await settle(5);
    expect(document.querySelector('.ending[data-ending="held"]')?.textContent?.trim()).toBe('the line is still open.');
  });
});

describe('installer and reading text per case', () => {
  const run = async (caseId?: string) => {
    vi.useFakeTimers();
    window.matchMedia = ((q: string) => ({ matches: q.includes('reduce'), addEventListener() {}, removeEventListener() {} })) as never;
    const a = mount(InstallerPane, { target: document.body, props: { caseId } });
    await vi.advanceTimersByTimeAsync(10_000);
    const text = document.body.textContent ?? '';
    unmount(a);
    document.body.innerHTML = '';
    return text;
  };
  it('the desk installer names the desk phone; Wakefield does not; the location step is in both', async () => {
    const desk = await run('night-desk');
    expect(desk).toContain(DESK_PHONE_STEP.label);
    expect(desk).toContain('Verifying local exchange');
    expect(desk).toContain('local exchange check needs your approximate position. nothing is stored.');
    const wf = await run();
    expect(wf).not.toContain(DESK_PHONE_STEP.label);
    expect(wf).toContain('Verifying local exchange');
  });
  it('the desk reading dossier holds no fragment, no relay group, no lowtide, and every log stops mid-sentence', () => {
    const g = generate(0, 'night-desk');
    const all = [...ND_EMAILS.flatMap((e) => [e.from, e.to ?? '', e.subject, e.body]), ...ND_CONTACTS.map((c) => c.handle), ...Object.values(ND_LOGS).flatMap((l) => l.map((x) => x.text))].join('\n');
    for (const grp of g.relayCode.split('-')) expect(all).not.toContain(grp);
    for (const decoy of ['217', '311', '305']) expect(all).not.toContain(decoy);
    expect(all).not.toMatch(/lowtide|seat|you called/i);
    expect(ND_CONTACTS.map((c) => c.handle).sort()).toEqual(['tally', 'wren19']);
    for (const log of Object.values(ND_LOGS)) expect(log[log.length - 1]!.text).not.toMatch(/[.!?"]$/);
    for (const e of ND_EMAILS) expect(e.from).toMatch(/\.invalid$/);
    for (const line of Object.values(ND_LOGS).flatMap((l) => l.map((x) => x.text))) expect(filterToken(line, [])).toBe(line);
  });
  it('the dossier archive page is the shipped file', () => {
    const file = readFileSync('public/artefacts/night-desk/forum-thread-1213.html', 'utf8');
    expect(NIGHT_DESK_DOSSIER.forumUrl).toBe('http://archive.thehum.invalid/night-desk/forum-thread-1213.html');
    expect(file).toContain('does anyone have the rota');
  });
});
