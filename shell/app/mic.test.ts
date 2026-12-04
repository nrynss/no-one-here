import { afterEach, describe, expect, it } from 'vitest';
import { flushSync, mount, tick, unmount } from 'svelte';
import { MockCastEngine } from '../../cast/mock.js';
import { SAVE_KEY, newSave } from './session.js';
import { generate } from '../../core/case/generator.js';
import { serialise } from '../../core/save/index.js';
import type { Engines } from './engines.js';
import type { Bridge } from './bridge.js';

// The whole screen with a scripted mic: no WebGPU, no network, no real microphone.
interface FakeMic {
  enable: () => Promise<void>;
  calls: string[];
  say(text: string): void;
}
function setup(mic: FakeMic, script: string[][] = [['ok.']]) {
  let onTranscript: (t: string) => void = () => {};
  const factory = (_d: string[], cb: (t: string) => void): Engines => {
    onTranscript = cb;
    return {
      cast: new MockCastEngine(script),
      tts: { ready: async () => {}, speak: async (_v, s) => { for await (const _ of s); }, setContacts() {} },
      stt: {
        ready: async () => {},
        enable: () => mic.enable(),
        disable() {},
        pause: () => void mic.calls.push('pause'),
        resume: () => void mic.calls.push('resume'),
      },
      dispose() {},
    };
  };
  mic.say = (t) => onTranscript(t);
  return factory;
}
const fakeMic = (enable: () => Promise<void> = async () => {}): FakeMic => ({ enable, calls: [], say: () => {} });

const settle = async () => {
  for (let i = 0; i < 20; i++) {
    await new Promise((r) => setTimeout(r, 5));
    await tick();
  }
};
const text = (sel: string) => document.querySelector(sel)?.textContent?.replace(/\s+/g, ' ').trim();
const micButton = () => [...document.querySelectorAll('.micbtn')].find((b) => b.textContent === '[ MIC ]') as HTMLButtonElement;
const micLine = () => text('.mic-line');

let app: ReturnType<typeof mount> | undefined;
let bridge: Bridge | undefined;
afterEach(() => {
  if (app) unmount(app);
  app = undefined;
  bridge = undefined;
  document.body.innerHTML = '';
  localStorage.clear();
});

async function boot(mic: FakeMic, props: Record<string, unknown> = {}, beat = 3) {
  const st = newSave(generate(0));
  st.currentBeat = beat; // Beat 1 done: live play
  localStorage.setItem(SAVE_KEY, serialise(st));
  const { default: App } = await import('../App.svelte');
  app = mount(App, {
    target: document.body,
    props: { fadeMs: 0, sleep: async () => {}, engineFactory: setup(mic), onbridge: (b: Bridge) => (bridge = b), ...props },
  });
  await settle();
  document.querySelector<HTMLButtonElement>('.landing button')?.click(); // a saved case waits on the landing page until START
  await settle();
}

describe('F1 F3: the mic button and its label', () => {
  it('the box says how to talk, and a real [ MIC ] button sits in the input row', async () => {
    await boot(fakeMic());
    expect(micButton().textContent).toBe('[ MIC ]');
    expect(micButton().closest('.btn-row')).toBeTruthy();
    expect(micButton().closest('.pair')!.textContent).toContain('[ SEND ]'); // [ MIC ] never sits alone on a row
    expect(document.querySelector('textarea')!.placeholder).toBe('type, or press [ MIC ]');
    expect(micLine()).toContain('mic off');
  });

  it('F2: pressing it shows plain "connecting" text at once, then listening, and the placeholder changes', async () => {
    let finish!: () => void;
    await boot(fakeMic(() => new Promise<void>((r) => (finish = r))));
    micButton().click();
    await tick();
    expect(micLine()).toContain('mic: connecting… voice files loading');
    finish();
    await settle();
    expect(micLine()).toContain('mic on — listening');
    expect(document.querySelector('.mic.listening')).toBeTruthy(); // signal red only here
    expect(document.querySelector('textarea')!.placeholder).toBe('type or speak…');
    expect(micButton().disabled).toBe(true);
  });

  it('the label is readable by a screen reader (not aria-hidden)', async () => {
    await boot(fakeMic());
    expect(document.querySelector('.mic-line')!.closest('[aria-hidden="true"]')).toBeNull();
    expect(document.querySelector('.mic-label')!.getAttribute('aria-hidden')).toBeNull();
  });

  it('F3: the state follows the turn lock: paused while a contact talks, listening after', async () => {
    const mic = fakeMic();
    await boot(mic);
    micButton().click();
    await settle();
    const release = bridge!.hold('torch042');
    await settle();
    expect(micLine()).toContain('mic paused — they are talking');
    expect(document.querySelector('.mic.listening')).toBeNull(); // not red while paused
    expect(mic.calls).toContain('pause');
    release();
    await settle();
    expect(micLine()).toContain('mic on — listening');
    expect(mic.calls.at(-1)).toBe('resume');
  });

  it('the menu entry still starts the mic', async () => {
    await boot(fakeMic());
    const link = [...document.querySelectorAll('nav.menu button')].find((b) => b.textContent?.includes('CONNECT')) as HTMLButtonElement;
    link.click();
    await settle();
    expect(micLine()).toContain('listening');
  });
});

describe('F5: a refused or failed mic says so in plain text', () => {
  it('denied: plain text, the button stays off, the watcher bluff still follows', async () => {
    const err = Object.assign(new Error('denied'), { name: 'NotAllowedError' });
    await boot(fakeMic(() => Promise.reject(err)));
    micButton().click();
    await settle();
    expect(text('.notice')).toContain('mic blocked — allow it in the browser address bar, or type');
    expect(micLine()).toContain('mic blocked — type instead');
    expect(micButton().disabled).toBe(true);
    expect(document.querySelector('.contacts .unread')).toBeTruthy(); // the in-fiction follow-up line waits in its own thread; the To: line stays put
  });

  it('error: plain text, and the button works again', async () => {
    let n = 0;
    await boot(fakeMic(() => (n++ === 0 ? Promise.reject(new Error('no models')) : Promise.resolve())));
    micButton().click();
    await settle();
    expect(text('.notice')).toContain('mic could not start');
    expect(micLine()).toContain('mic did not start');
    expect(micButton().disabled).toBe(false);
    micButton().click();
    await settle();
    expect(micLine()).toContain('listening');
    expect(document.querySelector('.notice')).toBeNull(); // the old failure text is gone after a good retry
  });

  it('the mic opened in the middle of a line is shut again at once', async () => {
    let finish!: () => void;
    const mic = fakeMic(() => new Promise<void>((r) => (finish = r)));
    await boot(mic);
    micButton().click();
    await tick();
    bridge!.hold('torch042');
    await settle();
    expect(mic.calls).toEqual(['pause']); // the lock shuts the mic that is not open yet
    finish();
    await settle();
    expect(mic.calls).toEqual(['pause', 'pause']); // and the open mic is shut again
    expect(micLine()).toContain('mic paused');
  });
});

describe('F4: speech heard while a contact talks', () => {
  it('shows a one-line notice, asks for the interruption line, and never reads the words', async () => {
    const mic = fakeMic();
    await boot(mic);
    const before = document.querySelectorAll('.msg').length;
    bridge!.hold('torch042');
    await settle();
    mic.say('dial');
    await settle();
    expect(text('.notice')).toBe('(they are still talking. wait.)');
    expect(document.querySelectorAll('.msg.player')).toHaveLength(0);
    expect(document.body.textContent).not.toContain('dial');
    expect(document.querySelectorAll('.msg').length).toBe(before + 1); // the authored interruption line
  });

  it('heard while idle: a YOU line, as before', async () => {
    const mic = fakeMic();
    await boot(mic);
    mic.say('hello there');
    await settle();
    expect(text('.msg.player .text')).toBe('hello there');
  });
});

describe('F6: the what-now strip', () => {
  it('says to wait while a contact talks, and "your turn" after a quiet spell', async () => {
    await boot(fakeMic(), { yourTurnMs: 40 });
    await new Promise((r) => setTimeout(r, 1500)); // the status bar swaps its progress bar for the strip
    await settle();
    expect(text('[data-testid="hint"]')).toBe('your turn. type.'); // the mic is off
    const release = bridge!.hold('torch042');
    await settle();
    expect(text('[data-testid="hint"]')).toBe('torch042 is talking. wait.');
    release();
    await settle();
    expect(text('[data-testid="hint"]')).toBe('your turn. type.');
  });

  it('says "or speak" only when the mic is on', async () => {
    await boot(fakeMic(), { yourTurnMs: 40 });
    micButton().click();
    await new Promise((r) => setTimeout(r, 1500));
    await settle();
    expect(text('[data-testid="hint"]')).toBe('your turn. type, or speak.');
  });

  it('the quiet timer does not run while a contact talks', async () => {
    await boot(fakeMic(), { yourTurnMs: 400 });
    await new Promise((r) => setTimeout(r, 1500));
    const release = bridge!.hold('torch042');
    await new Promise((r) => setTimeout(r, 700)); // longer than the quiet time
    release();
    await settle();
    expect(text('[data-testid="hint"]')).toBe(''); // the quiet time starts again from the release
    await new Promise((r) => setTimeout(r, 500));
    expect(text('[data-testid="hint"]')).toBe('your turn. type.');
  });
});

describe('F9: the NEW MAIL line stays until the player opens the INBOX', () => {
  it('survives another notice, goes when a tab is clicked', async () => {
    const real = globalThis.fetch;
    globalThis.fetch = (async () => new Response('From: torch042@thehum.invalid\nSubject: the site went up\n\nthe site went up.')) as typeof fetch;
    try {
      await run();
    } finally {
      globalThis.fetch = real;
    }
  });
  async function run() {
    await boot(fakeMic(), { yourTurnMs: 100000 });
    const send = async (line: string) => {
      const box = document.querySelector('textarea') as HTMLTextAreaElement;
      box.value = line;
      box.dispatchEvent(new Event('input', { bubbles: true }));
      flushSync();
      box.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
      await settle();
    };
    await send('hi torch042, i am here'); // F1 lands: a fax (a chip and the strip say so, no notice line), and no mail yet
    expect(text('.notice.mail')).toBe('✉ NEW FAX — click to open it'); // it says what it is
    expect(text('.notice:not(.mail)')).toBeUndefined();
    (document.querySelector('.notice.mail') as HTMLButtonElement).click(); // and a click opens the fax, on the FAX tab
    await settle();
    expect(document.getElementById('inbox-tab-fax')!.getAttribute('aria-selected')).toBe('true');
    expect(document.querySelector('.notice.mail')).toBeNull();
    await send('the fax says three one four'); // F1 found: F2 (the voicemail) lands as mail
    expect(text('.notice.mail')).toBe('✉ NEW VOICEMAIL — click to open it');
    (document.getElementById('inbox-tab-inbox') as HTMLButtonElement).click();
    await settle();
    expect(document.querySelector('.notice.mail')).toBeNull();
    await new Promise((r) => setTimeout(r, 1500)); // the status bar swaps its bar for the strip
    expect(text('[data-testid="hint"]')).not.toContain('new mail'); // opening the INBOX also clears the mail cue
  }
});

describe('F7: menu and HELP', () => {
  it('HELP carries the talk lines', async () => {
    const { default: HelpPanel } = await import('../panels/HelpPanel.svelte');
    const h = mount(HelpPanel, { target: document.body, props: {} });
    expect(document.body.textContent).toContain('talk: press [ MIC ] and speak. wait for them to finish first.');
    expect(document.body.textContent).toContain('if nothing happens, say hi.');
    unmount(h);
  });
});
