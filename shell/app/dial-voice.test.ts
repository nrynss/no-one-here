import { afterEach, describe, expect, it } from 'vitest';
import { mount, tick, unmount } from 'svelte';
import { MockCastEngine } from '../../cast/mock.js';
import { SAVE_KEY, newSave } from './session.js';
import { generate } from '../../core/case/generator.js';
import { serialise } from '../../core/save/index.js';
import type { Engines } from './engines.js';

// A spoken "dial" (or call, ring, connect, or a mishearing) presses DIAL only when the button is ready.
let say: (t: string) => void = () => {};
let cast = new MockCastEngine([['ok.'], ['ok.'], ['ok.']]);
const factory = (): Engines => ({
  cast: (cast = new MockCastEngine([['ok.'], ['ok.'], ['ok.']])),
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
let app: ReturnType<typeof mount> | undefined;
const realFetch = globalThis.fetch;
afterEach(() => {
  if (app) unmount(app);
  app = undefined;
  document.body.innerHTML = '';
  localStorage.clear();
  globalThis.fetch = realFetch;
});

async function boot(ids: string[]) {
  globalThis.fetch = (async () => new Response('From: torch042@thehum.invalid\nSubject: x\n\nx')) as typeof fetch;
  const st = newSave(generate(0));
  st.currentBeat = 3;
  st.unlockedFragments.push(...ids);
  st.shownFacts.push('beat:guided', 'greeting', ...ids.map((i) => `found:${i}`));
  localStorage.setItem(SAVE_KEY, serialise(st));
  const { default: App } = await import('../App.svelte');
  const engineFactory = (_d: string[], cb: (t: string) => void) => ((say = cb), factory());
  app = mount(App, { target: document.body, props: { fadeMs: 0, sleep: async () => {}, yourTurnMs: 100000, engineFactory } });
  await settle();
  document.querySelector<HTMLButtonElement>('.landing button')?.click(); // a saved case waits on the landing page until START
  await settle();
  for (let i = 0; i < 80 && !document.querySelector('[data-testid="hint"]'); i++) await new Promise((r) => setTimeout(r, 25));
  await settle(2);
}
const dialling = () => !!document.querySelector('[data-testid="log"]');

describe('spoken DIAL command, whole screen', () => {
  it.each(['dial', 'Dion.', 'call them', 'ring', 'connect me'])('all three groups found: "%s" presses DIAL', async (t) => {
    await boot(['F1', 'F2', 'F3']);
    expect(document.querySelector('.dial.ready')).toBeTruthy();
    say(t);
    await settle();
    expect(dialling()).toBe(true);
    expect(cast.calls).toHaveLength(0); // the line never reaches the model
    expect(document.body.textContent).not.toContain('ok.'); // and no contact answered it
  });

  it('a near miss ("dinner") is chat and does not dial', async () => {
    await boot(['F1', 'F2', 'F3']);
    say('dinner');
    await settle();
    expect(dialling()).toBe(false);
    expect(document.querySelector('.dial.ready')).toBeTruthy();
  });

  it('two groups found: "dial" does nothing but chat, and fills no group', async () => {
    await boot(['F1', 'F2']);
    const before = [...document.querySelectorAll('[data-testid="slot"] .digit')].length;
    say('dial');
    await settle();
    expect(dialling()).toBe(false);
    expect(document.querySelector('.dial.ready')).toBeNull();
    expect([...document.querySelectorAll('[data-testid="slot"] .digit')].length).toBe(before);
  });
});
