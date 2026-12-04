import { afterEach, describe, expect, it } from 'vitest';
import { flushSync, mount, tick, unmount } from 'svelte';
import { MockCastEngine } from '../../cast/mock.js';
import { SAVE_KEY, newSave } from './session.js';
import { generate } from '../../core/case/generator.js';
import { serialise } from '../../core/save/index.js';
import type { Engines } from './engines.js';
import { cueOf, mediumOf, openActionOf } from './script.js';
import { VOICEMAIL_EMAIL, VOICEMAIL_WHO, voicemailWhoFor } from './voicemail.js';

// The whole screen with a mock model and a silent voice: the guided path as the player sees it (slice S2).
const factory = (script: string[][] = [['ok.'], ['ok.'], ['ok.'], ['ok.'], ['ok.'], ['ok.']]) => (): Engines => ({
  cast: new MockCastEngine(script),
  tts: { ready: async () => {}, speak: async (_v, s) => { for await (const _ of s); }, setContacts() {} },
  stt: { ready: async () => {}, enable: async () => {}, disable() {} },
  dispose() {},
});

const settle = async () => {
  for (let i = 0; i < 20; i++) {
    await new Promise((r) => setTimeout(r, 5));
    await tick();
  }
};
const slots = () => document.querySelectorAll('[data-testid="slot"] .digit').length;
const body = () => document.body.textContent ?? '';

let app: ReturnType<typeof mount> | undefined;
const realFetch = globalThis.fetch;
afterEach(() => {
  if (app) unmount(app);
  app = undefined;
  document.body.innerHTML = '';
  localStorage.clear();
  globalThis.fetch = realFetch;
});

async function boot(setup: (st: ReturnType<typeof newSave>) => void = () => {}) {
  globalThis.fetch = (async () => new Response('From: torch042@thehum.invalid\nSubject: the site went up\n\nit is on the site now.')) as typeof fetch;
  const st = newSave(generate(0));
  st.currentBeat = 3;
  setup(st);
  localStorage.setItem(SAVE_KEY, serialise(st));
  const { default: App } = await import('../App.svelte');
  app = mount(App, { target: document.body, props: { fadeMs: 0, sleep: async () => {}, yourTurnMs: 100000, engineFactory: factory() } });
  await settle();
  document.querySelector<HTMLButtonElement>('.landing button')?.click(); // a saved case waits on the landing page until START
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
const saved = () => JSON.parse(localStorage.getItem(SAVE_KEY)!) as { shownFacts: string[]; unlockedFragments: string[] };
const found = (...ids: string[]) => (st: ReturnType<typeof newSave>) => {
  st.unlockedFragments.push(...ids);
  st.shownFacts.push('beat:guided', 'greeting', ...ids.map((i) => `found:${i}`));
};

describe('S2: the guided path on the real screen', () => {
  it('the dialer fills from findings, not deliveries; the site-pointer mail comes with F2 found, not with F1', async () => {
    await boot();
    await send('hi torch042, i am here');
    expect(saved().unlockedFragments).toEqual(['F1']);
    expect(slots()).toBe(0); // delivered, not found
    expect(body()).not.toContain('the site went up'); // not on F1 delivery
    await send('the fax says three one four');
    expect(slots()).toBe(3);
    expect(saved().unlockedFragments).toEqual(['F1', 'F2']);
    expect(body()).toContain('Voicemail (1 new message)'); // the transcript is in the inbox
    expect(document.querySelector('[data-testid="who-to-tell"]')?.textContent).toBe(VOICEMAIL_WHO); // and who to tell
    expect(body()).not.toContain('the site went up'); // F2 is delivered, not found
    await send('she says nine seven one');
    expect(slots()).toBe(6);
    expect(body()).toContain('the site went up'); // F2 found: the archive lead appears
  });

  it('a save with F1 and F2 found puts the site-pointer mail and six digits back, silently', async () => {
    await boot(found('F1', 'F2'));
    expect(slots()).toBe(6);
    expect(body()).toContain('the site went up');
    expect(document.querySelector('.notice.mail')).toBeNull(); // a restore says nothing new
  });

  it('a save with F1 delivered and not found shows no digits and brings the fax cue back', async () => {
    await boot((st) => {
      st.unlockedFragments.push('F1');
      st.shownFacts.push('beat:guided', 'greeting');
    });
    expect(slots()).toBe(0);
    await new Promise((r) => setTimeout(r, 1500)); // the status bar swaps its bar for the strip
    expect(document.querySelector('[data-testid="hint"]')?.textContent).toMatch(/fax/i);
  });

  it('an old save (no marker) keeps its digits', async () => {
    await boot((st) => st.unlockedFragments.push('F1', 'F2'));
    expect(slots()).toBe(6);
  });
});

describe('S2: cues and wording for every seed', () => {
  it('the voicemail is the only "voicemail": no other seed says it, and every medium has an openable home', () => {
    for (let s = 0; s < 100; s++) {
      const g = generate(s);
      for (const f of g.fragments) {
        const m = mediumOf(g, f);
        const c = cueOf(g, f);
        if (m !== 'voicemail') expect(c.text, `seed ${s} ${f.id}`).not.toMatch(/voicemail/i);
        expect(c.itemId).toBeTruthy();
        if (m === 'voicemail') expect(s === 0 && f.id === 'F2').toBe(true);
        else expect(['fax', 'archive', 'mail']).toContain(m);
        expect(openActionOf(g, f).id).toBe(c.itemId);
      }
    }
    expect(openActionOf(generate(0), generate(0).fragments[1]!)).toEqual({ label: 'Open voicemail', kind: 'mail', id: VOICEMAIL_EMAIL.id });
  });

  it('the voicemail transcript says who must hear it, with no digit', () => {
    expect(voicemailWhoFor()).toBe(VOICEMAIL_WHO);
    expect(voicemailWhoFor('night-desk')).toMatch(/wren19/);
    expect(VOICEMAIL_EMAIL.body).not.toContain(VOICEMAIL_WHO); // it shows once, under the transcript
    expect(VOICEMAIL_WHO).toMatch(/torch042/);
    expect(VOICEMAIL_WHO.replaceAll('torch042', '')).not.toMatch(/\d/); // the handle is the only digit
  });
});
