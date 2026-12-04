import { afterEach, describe, expect, it } from 'vitest';
import { flushSync, mount, tick, unmount } from 'svelte';
import { MockCastEngine } from '../../cast/mock.js';
import { SAVE_KEY, newSave } from './session.js';
import { generate } from '../../core/case/generator.js';
import { serialise } from '../../core/save/index.js';
import type { Engines } from './engines.js';

// The whole screen with a mock model, a silent voice and a mic that is never used: no WebGPU, no network.
function engines(script: string[][]): Engines {
  return {
    cast: new MockCastEngine(script),
    tts: { ready: async () => {}, speak: async (_v, s) => { for await (const _ of s); }, setContacts() {} },
    stt: { ready: async () => {}, enable: async () => {}, disable() {} },
    dispose() {},
  };
}

const settle = async () => {
  for (let i = 0; i < 20; i++) {
    await new Promise((r) => setTimeout(r, 5));
    await tick();
  }
};

let app: ReturnType<typeof mount> | undefined;
afterEach(() => {
  if (app) unmount(app);
  app = undefined;
  document.body.innerHTML = '';
  localStorage.clear();
});

describe('App: the loop on the real screen', () => {
  it('a resumed game plays: the player types, the contact answers with filtered text, the save advances', async () => {
    const g = generate(0);
    const st = newSave(g);
    st.currentBeat = 2; // Beat 1 already done: resume straight to live play
    localStorage.setItem(SAVE_KEY, serialise(st));
    const { default: App } = await import('../App.svelte');
    app = mount(App, {
      target: document.body,
      props: {
        fadeMs: 0,
        sleep: async () => {},
        engineFactory: () => engines([['the fax is waiting. ', 'call 212-867-', '5309 or bob@gmail.com now please'], ['ok.']]),
      },
    });
    await settle();
    document.querySelector<HTMLButtonElement>('.landing button')?.click(); // a saved case waits on the landing page until START
    await settle();
    const box = document.querySelector('textarea') as HTMLTextAreaElement;
    expect(box).toBeTruthy();
    box.value = 'hi torch042, i am here';
    box.dispatchEvent(new Event('input', { bubbles: true }));
    flushSync();
    box.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    await settle();
    expect(document.body.textContent).toContain('the fax is waiting');
    expect(document.body.textContent).not.toMatch(/5309|gmail/); // filtered before it reached the pane
    const saved = JSON.parse(localStorage.getItem(SAVE_KEY)!);
    expect(saved.unlockedFragments).toEqual(['F1']); // unlocked by the player's words, saved at once
    expect(document.body.textContent).toMatch(/FAX\[1\]/); // the fax reached the inbox (unread badge)
    // delivered is not found: the fax is in the inbox, but the dialer stays empty until the player reports its group
    expect(document.querySelectorAll('[data-testid="slot"] .digit')).toHaveLength(0);
    box.value = 'the fax says three one four';
    box.dispatchEvent(new Event('input', { bubbles: true }));
    flushSync();
    box.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    await settle();
    expect(JSON.parse(localStorage.getItem(SAVE_KEY)!).shownFacts).toContain('found:F1');
    expect(document.querySelectorAll('[data-testid="slot"] .digit')).toHaveLength(3);
  });

  it('a Long Night reopen shows the voice and no installer', async () => {
    localStorage.setItem('thehum:closed', '{"seed":0}');
    const { default: App } = await import('../App.svelte');
    app = mount(App, { target: document.body, props: { sleep: async () => {} } });
    await settle();
    expect(document.body.textContent).toContain('same night');
    expect(document.body.textContent).not.toContain('Press any key');
  });
});

// Reviewer round on PR #19: save guards, resume, import, engines.
const hidden = () => {
  Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'hidden' });
  document.dispatchEvent(new Event('visibilitychange'));
  window.dispatchEvent(new Event('beforeunload'));
};

async function boot(st: ReturnType<typeof newSave>, props: Record<string, unknown> = {}) {
  localStorage.setItem(SAVE_KEY, serialise(st));
  const { default: App } = await import('../App.svelte');
  app = mount(App, { target: document.body, props: { fadeMs: 0, sleep: async () => {}, engineFactory: () => engines([['ok.']]), ...props } });
  await settle();
  document.querySelector<HTMLButtonElement>('.landing button')?.click(); // a saved case waits on the landing page until START
  await settle();
}

describe('App: review fixes', () => {
  afterEach(() => {
    Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'visible' });
  });

  it('R1: after "close the case", tab hide and unload do not write the save back', async () => {
    const st = newSave(generate(0));
    st.currentBeat = 5;
    st.endingReached = 'unfinished'; // the reveal happened: the close button is showing
    await boot(st);
    const btn = [...document.querySelectorAll('button')].find((b) => b.textContent?.includes('close the case'))!;
    expect(btn).toBeTruthy();
    btn.click();
    await settle();
    expect(localStorage.getItem(SAVE_KEY)).toBeNull();
    hidden();
    expect(localStorage.getItem(SAVE_KEY)).toBeNull();
    expect(localStorage.getItem('thehum:closed')).toBe('{"seed":0}');
  });

  it('R1: a Long Night session never writes the synthetic state to the save', async () => {
    localStorage.setItem('thehum:closed', '{"seed":0}');
    const { default: App } = await import('../App.svelte');
    app = mount(App, { target: document.body, props: { sleep: async () => {} } });
    await settle();
    hidden();
    expect(localStorage.getItem(SAVE_KEY)).toBeNull();
  });

  it('R4: a save at Beat 1 plays Beat 1 on resume (cold open, "who is this?")', async () => {
    const st = newSave(generate(0)); // currentBeat 1, as a tab-hide autosave leaves it
    await boot(st);
    expect(document.body.textContent).toContain('who is this?');
  });

  it('R4: a resumed game puts unlocked fragments back in the inbox and dialer', async () => {
    const st = newSave(generate(0));
    st.currentBeat = 3;
    st.unlockedFragments = ['F1'];
    await boot(st);
    expect(document.body.textContent).toMatch(/FAX\[1\]/);
    expect(document.querySelectorAll('[data-testid="slot"] .digit')).toHaveLength(3);
  });

  it('R5: an import is not overwritten by the outgoing session on unload', async () => {
    const old = newSave(generate(0));
    old.currentBeat = 3;
    let reloaded = 0;
    await boot(old, { reload: () => void reloaded++ });
    const imported = newSave(generate(0));
    imported.currentBeat = 7;
    imported.unlockedFragments = ['F1', 'F2'];
    const input = document.querySelector('input[type=file]') as HTMLInputElement;
    const file = { text: async () => serialise(imported) } as unknown as File;
    Object.defineProperty(input, 'files', { value: [file] });
    input.dispatchEvent(new Event('change', { bubbles: true }));
    await settle();
    // B2: nothing is replaced until the player says yes.
    expect(reloaded).toBe(0);
    expect(document.body.textContent).toContain('Replace the game you are playing');
    (Array.from(document.querySelectorAll('.menu button')).find((b) => /NO, KEEP/.test(b.textContent ?? '')) as HTMLButtonElement).click();
    await settle();
    expect(document.body.textContent).not.toContain('Replace the game you are playing');
    expect(reloaded).toBe(0);
    input.dispatchEvent(new Event('change', { bubbles: true }));
    await settle();
    (Array.from(document.querySelectorAll('.menu button')).find((b) => /YES, REPLACE/.test(b.textContent ?? '')) as HTMLButtonElement).click();
    await settle();
    expect(reloaded).toBe(1);
    hidden();
    expect(JSON.parse(localStorage.getItem(SAVE_KEY)!).currentBeat).toBe(7);
  });

  it('R7: the voice modem button enables once the engines exist', async () => {
    const st = newSave(generate(0));
    st.currentBeat = 3;
    await boot(st);
    const b = [...document.querySelectorAll('button')].find((x) => x.textContent?.startsWith('CONNECT')) as HTMLButtonElement;
    expect(b.disabled).toBe(false);
  });
});
