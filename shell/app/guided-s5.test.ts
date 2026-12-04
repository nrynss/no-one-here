import { afterEach, describe, expect, it } from 'vitest';
import { flushSync, mount, tick, unmount } from 'svelte';
import { MockCastEngine } from '../../cast/mock.js';
import { SAVE_KEY, newSave } from './session.js';
import { generate } from '../../core/case/generator.js';
import { serialise } from '../../core/save/index.js';
import type { Engines } from './engines.js';
import { CLOSE_HINT, DIAL_HINT } from './hint.js';
import type { Bridge } from './bridge.js';

// S5: the whole screen wired together. A mock model, a silent voice, no network.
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
const strip = () => document.querySelector('[data-testid="hint"]')?.textContent ?? '';
const waitForStrip = async () => {
  for (let i = 0; i < 80 && !document.querySelector('[data-testid="hint"]'); i++) await new Promise((r) => setTimeout(r, 25));
  await settle(2);
};
const html = { headers: { 'content-type': 'text/html' } };
const button = (label: string) => [...document.querySelectorAll('button')].find((b) => b.textContent?.includes(label)) as HTMLButtonElement | undefined;

let app: ReturnType<typeof mount> | undefined;
const realFetch = globalThis.fetch;
afterEach(() => {
  if (app) unmount(app);
  app = undefined;
  document.body.innerHTML = '';
  localStorage.clear();
  globalThis.fetch = realFetch;
  delete (globalThis as { AudioContext?: unknown }).AudioContext;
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
  await waitForStrip();
}
async function send(line: string) {
  const box = document.querySelector('textarea') as HTMLTextAreaElement;
  box.value = line;
  box.dispatchEvent(new Event('input', { bubbles: true }));
  flushSync();
  box.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
  await settle();
}
const delivered = (...ids: string[]) => (st: ReturnType<typeof newSave>) => {
  st.unlockedFragments.push(...ids);
  st.shownFacts.push('beat:guided', 'greeting');
};
const found = (...ids: string[]) => (st: ReturnType<typeof newSave>) => {
  st.unlockedFragments.push(...ids);
  st.shownFacts.push('beat:guided', 'greeting', ...ids.map((i) => `found:${i}`));
};

describe('S5: one cue, cleared by opening the item from any pane', () => {
  it('a delivered fax shows the fax cue in the strip; opening it from the INBOX pane (not the chip) ends the cue', async () => {
    await boot(delivered('F1'));
    expect(strip()).toMatch(/a fax came through/);
    button('FAX')!.click(); // the tab, in another pane
    await settle(2);
    expect(strip()).toMatch(/a fax came through/); // the tab alone is not the item
    (document.querySelector('[role="tabpanel"] li button, [role="tabpanel"] [role="option"], [role="tabpanel"] button') as HTMLElement).click();
    await settle(2);
    expect(strip()).toBe('read the fax. tell torch042 the group on it.');
  });

  it('the "Open fax" chip under the contact line opens the FAX tab and the fax in one click, and ends the cue', async () => {
    await boot();
    await send('hello there');
    const chip = button('Open fax');
    expect(chip, 'chip under the line').toBeTruthy();
    expect(strip()).toMatch(/a fax came through/);
    chip!.click();
    await settle(2);
    expect(document.querySelector('#inbox-tab-fax')?.getAttribute('aria-selected')).toBe('true');
    expect(document.querySelector('[role="tabpanel"] img')).toBeTruthy(); // the fax image is open
    expect(strip()).toBe('read the fax. tell torch042 the group on it.');
  });

  it('a report that is accepted ends the cue even if the item was never opened', async () => {
    await boot();
    await send('hello there');
    expect(strip()).toMatch(/a fax came through/);
    await send('the fax says three one four');
    expect(strip()).not.toMatch(/a fax came through|read the fax/);
  });
});

describe('S5: [ NEED A HINT? ]', () => {
  it('rung 1 names the place, rung 2 narrows it, and a found lead clears the line', async () => {
    await boot(delivered('F1'));
    button('NEED A HINT')!.click();
    await settle(2);
    const line = () => document.querySelector('[data-testid="hint-line"]')?.textContent ?? '';
    expect(line()).toMatch(/INBOX, on the FAX tab/);
    button('NEED A HINT')!.click();
    await settle(2);
    expect(line()).toMatch(/one group is printed on it/);
    for (const t of [line(), strip()]) expect(t.replaceAll('torch042', '')).not.toMatch(/\d|keep asking/); // the handle holds digits
    await send('the fax says three one four');
    expect(line()).toBe('');
  });

  it('with no lead open the hint line says what to do next, not nothing', async () => {
    await boot();
    button('NEED A HINT')!.click();
    await settle(2);
    expect(document.querySelector('[data-testid="hint-line"]')?.textContent).toMatch(/say hi and ask what happened/);
  });
});

describe('S5: [ NEED A HINT? ] when all groups are in', () => {
  it('says press DIAL, not "say hi"', async () => {
    await boot(found('F1', 'F2', 'F3'));
    button('NEED A HINT')!.click();
    await settle(2);
    expect(document.querySelector('[data-testid="hint-line"]')?.textContent).toContain(DIAL_HINT);
  });
});

describe('S5: the recipient never moves on its own', () => {
  it('a line from another contact marks the thread and leaves the To: line on the contact the player picked', async () => {
    await boot();
    const other = [...document.querySelectorAll<HTMLElement>('.contacts button')].find((b) => b.textContent?.includes('spectre'))!;
    other.click();
    await settle(2);
    expect(document.querySelector('.contacts button.active .handle')?.textContent).toBe('spectre');
    await send('hello there'); // spectre answers; nobody else's line or typing cue moves the To: line
    expect(document.querySelector('.contacts button.active .handle')?.textContent).toBe('spectre');
    await send('and again');
    expect(document.querySelector('.contacts button.active .handle')?.textContent).toBe('spectre');
  });
});

describe('S5: the recipient moves only when the selected contact is gone', () => {
  type Ui = { showTyping(h: string): void; hideTyping(h: string): void; setPresence(h: string, on: boolean, seen?: string): void };
  let bridge: Bridge | undefined;
  const active = () => document.querySelector('.contacts button.active .handle')?.textContent;
  async function pickSpectre() {
    globalThis.fetch = (async () => new Response('x')) as typeof fetch;
    const st = newSave(generate(0));
    st.currentBeat = 3;
    localStorage.setItem(SAVE_KEY, serialise(st));
    const { default: App } = await import('../App.svelte');
    app = mount(App, { target: document.body, props: { fadeMs: 0, sleep: async () => {}, yourTurnMs: 100000, engineFactory: factory(), onbridge: (b: Bridge) => (bridge = b) } });
    await settle();
    document.querySelector<HTMLButtonElement>('.landing button')?.click(); // a saved case waits on the landing page until START
    await settle();
    await waitForStrip();
    [...document.querySelectorAll<HTMLElement>('.contacts button')].find((b) => b.textContent?.includes('spectre'))!.click();
    await settle(2);
    expect(active()).toBe('spectre');
    const ui = (bridge as unknown as { d: { ui: Ui; graph: ReturnType<typeof generate> } }).d;
    return { ui: ui.ui, ally: ui.graph.contacts[0]! };
  }

  it('another online contact shows typing, then speaks: To: stays spectre, the other thread is marked', async () => {
    const { ui, ally } = await pickSpectre();
    ui.showTyping(ally.handle);
    await settle(2);
    expect(active(), 'typing cue of another contact').toBe('spectre');
    ui.hideTyping(ally.handle);
    bridge!.say(ally, 'still here.');
    await settle(4);
    expect(active(), 'a line from another contact').toBe('spectre');
    expect(document.querySelector('.contacts .unread')).toBeTruthy();
  });

  it('when the selected contact goes offline, the next contact who speaks takes the To: line', async () => {
    const { ui, ally } = await pickSpectre();
    ui.setPresence('spectre', false, '11:58 PM');
    await settle(2);
    expect(active(), 'going offline alone moves nothing').toBe('spectre');
    bridge!.say(ally, 'still here.');
    await settle(4);
    expect(active()).toBe(ally.handle);
  });
});

describe('S5: dial and ending', () => {
  it('three groups found: the strip says DIAL and the button is ready', async () => {
    await boot(found('F1', 'F2', 'F3'));
    expect(strip()).toBe(DIAL_HINT);
    expect(document.querySelector('.dial.ready')).toBeTruthy();
  });

  it('a delivered but unreported third group does not make DIAL ready', async () => {
    await boot((st) => (found('F1', 'F2')(st), delivered('F3')(st)));
    expect(document.querySelector('.dial.ready')).toBeNull();
    expect(strip()).not.toBe(DIAL_HINT);
  });

  it('DIAL: the voice is the open thread, its lines show with no sound, the final page opens rendered from source view, then close or stay', async () => {
    globalThis.fetch = (async (u: RequestInfo | URL) => {
      const url = String(u);
      if (url.includes('reveal-thread')) return new Response('<html><body><p>learning from us</p></body></html>', html);
      if (url.endsWith('.html')) return new Response('<html><body><p>the archive</p></body></html>', html);
      return new Response('From: torch042@thehum.invalid\nSubject: the site went up\n\nx');
    }) as typeof fetch;
    const st = newSave(generate(0));
    st.currentBeat = 3;
    found('F1', 'F2', 'F3')(st);
    localStorage.setItem(SAVE_KEY, serialise(st));
    const { default: App } = await import('../App.svelte');
    app = mount(App, { target: document.body, props: { fadeMs: 0, sleep: async () => {}, yourTurnMs: 100000, engineFactory: factory() } });
    await settle();
    document.querySelector<HTMLButtonElement>('.landing button')?.click(); // a saved case waits on the landing page until START
    await settle();
    await waitForStrip();
    // The player is reading page source when the call comes in.
    button('[VIEW SOURCE]')!.click();
    await settle();
    expect(document.querySelector('[data-testid="source"]')).toBeTruthy();
    const voice = generate(0).contacts.find((c) => c.id === 'voice')!.handle;
    let sawTyping = false;
    const watch = new MutationObserver(() => (sawTyping ||= !!document.querySelector('.thread .typing')?.textContent?.includes(voice)));
    watch.observe(document.body, { childList: true, subtree: true, characterData: true });
    const tones: number[] = [];
    class FakeAudio {
      currentTime = 0;
      destination = {};
      state = 'running';
      sampleRate = 8000;
      resume = async () => {};
      createGain = () => ({ gain: { value: 0, setValueAtTime() {}, linearRampToValueAtTime() {} }, connect: (n: unknown) => n, disconnect() {} });
      createOscillator = () => (tones.push(1), { frequency: { value: 0, setValueAtTime() {}, linearRampToValueAtTime() {} }, connect: (n: unknown) => n, start() {}, stop() {}, disconnect() {}, type: 'sine' });
      createBuffer = () => ({ getChannelData: () => new Float32Array(1) });
      createBufferSource = () => ({ connect: (n: unknown) => n, start() {}, stop() {}, loop: false, buffer: null });
      createBiquadFilter = () => ({ connect: (n: unknown) => n, frequency: { value: 0 }, type: '' });
    }
    (globalThis as { AudioContext?: unknown }).AudioContext = FakeAudio;
    button('DIAL')!.click();
    expect(tones.length, 'the handshake sounds on DIAL').toBeGreaterThan(0);
    for (let i = 0; i < 400 && !document.querySelector('.close-case'); i++) await new Promise((r) => setTimeout(r, 50));
    watch.disconnect();
    expect(document.querySelector('.close-case'), 'close button after the last line').toBeTruthy();
    expect(sawTyping, 'the voice thread showed its typing cue before its first line').toBe(true);
    expect(document.querySelector('.contacts button.active .handle')?.textContent).toBe(voice);
    expect(document.querySelector('.thread')?.textContent).toContain('now it is learning from you.'); // text, with no sound
    expect(document.querySelector('[data-testid="source"]'), 'rendered, not source').toBeNull();
    expect(document.querySelector('iframe.page')?.getAttribute('srcdoc')).toContain('learning from us');
    expect(strip()).toBe(CLOSE_HINT);
    // Bug 2: a line typed to the voice gets a plain system line, never silence. The recipient stays the voice.
    await send('hello? is anyone there');
    expect(document.querySelector('.notice')?.textContent).toBe('the line is quiet. close the case, or stay.');
    expect(document.querySelector('.contacts button.active .handle')?.textContent).toBe(voice);
    // Bug 3: the hint button says what the strip says, not "say hi".
    button('NEED A HINT')!.click();
    await settle(2);
    expect(document.querySelector('[data-testid="hint-line"]')?.textContent).toContain(CLOSE_HINT);
  }, 30_000);
});
