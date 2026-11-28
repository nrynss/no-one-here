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
        engineFactory: () => engines([['group 314 is on the fax. ', 'call 212-867-', '5309 or bob@gmail.com now please']]),
      },
    });
    await settle();
    const box = document.querySelector('textarea') as HTMLTextAreaElement;
    expect(box).toBeTruthy();
    box.value = 'hi torch042, i am here';
    box.dispatchEvent(new Event('input', { bubbles: true }));
    flushSync();
    box.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    await settle();
    expect(document.body.textContent).toContain('group 314 is on the fax');
    expect(document.body.textContent).not.toMatch(/5309|gmail/); // filtered before it reached the pane
    const saved = JSON.parse(localStorage.getItem(SAVE_KEY)!);
    expect(saved.unlockedFragments).toEqual(['F1']); // unlocked by the player's words, saved at once
    expect(document.body.textContent).toMatch(/FAX\[1\]/); // the fax reached the inbox (unread badge)
    // the relay digits for F1 are in the dialer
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
