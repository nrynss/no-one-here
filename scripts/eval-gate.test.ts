// @vitest-environment node
import { mkdtempSync, existsSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { CARDS, NIGHT_DESK_CARDS, REGISTER_BANNED, downloadFile, firstSkips } from './eval-gate.js';
import { CARD_CHAR_CAP, CARD_TOKEN_LIMIT, cardTokens, copiesCardWords, scaffoldWords, tooShort } from './card-check.js';

afterEach(() => vi.unstubAllGlobals());

describe('eval-gate downloadFile', () => {
  it('writes the file and leaves no .part behind', async () => {
    const dest = join(mkdtempSync(join(tmpdir(), 'eg-')), 'f.bin');
    vi.stubGlobal('fetch', async () => new Response('hello'));
    await downloadFile('http://x/f', dest);
    expect(readFileSync(dest, 'utf8')).toBe('hello');
    expect(existsSync(`${dest}.part`)).toBe(false);
  });
  it('an interrupted transfer leaves nothing at dest, so a rerun fetches again', async () => {
    const dest = join(mkdtempSync(join(tmpdir(), 'eg-')), 'f.bin');
    const body = new ReadableStream({
      start(c) {
        c.enqueue(new TextEncoder().encode('par'));
        c.error(new Error('connection lost'));
      },
    });
    vi.stubGlobal('fetch', async () => new Response(body));
    await expect(downloadFile('http://x/f', dest)).rejects.toThrow('connection lost');
    expect(existsSync(dest)).toBe(false);
    expect(existsSync(`${dest}.part`)).toBe(false);
  });
});

describe('character cards', () => {
  it('are the cards the game ships: one source, no copy inside the gate', async () => {
    const { CARDS: shipped } = await import('../shell/app/cards.js');
    expect(CARDS).toEqual(shipped);
    expect(Object.keys(CARDS).sort()).toEqual(['m0xie', 'spectre', 'the-voice', 'torch042']);
    expect(readFileSync('scripts/eval-gate.ts', 'utf8')).not.toMatch(/You are (torch042|spectre|m0xie|the voice)/);
  });
  it('avoid assistant words, which the small model copies', () => {
    for (const [handle, card] of Object.entries(CARDS)) {
      expect(card, handle).not.toMatch(/\b(ai|assistant|chatbot|bot|model|program|help\w*|assist\w*|support)\b/i);
    }
  });
  it('stay within 120 LFM tokens, or the character cap when the tokenizer is not cached', async () => {
    for (const [handle, card] of Object.entries({ ...CARDS, ...NIGHT_DESK_CARDS })) {
      const n = await cardTokens(card);
      if (n === null) expect(card.length, handle).toBeLessThanOrEqual(CARD_CHAR_CAP);
      else expect(n, handle).toBeLessThanOrEqual(CARD_TOKEN_LIMIT);
    }
  });
  it('carry no never-says line, which the model copies', () => {
    for (const [handle, card] of Object.entries({ ...CARDS, ...NIGHT_DESK_CARDS })) expect(card, handle).not.toMatch(/never says/i);
  });
  it('the Night Desk cards are the ones the game ships', async () => {
    const { NIGHT_DESK_CARDS: shipped } = await import('../shell/app/cards.js');
    expect(NIGHT_DESK_CARDS).toEqual(shipped);
  });
});

describe('eval-gate REGISTER_BANNED card words', () => {
  const hit = (t: string) => REGISTER_BANNED.some((re) => re.test(t));
  it('fails a reply that continues the card', () => {
    for (const t of ['lowers', 'lowercase', 'handle: thin, far away', 'never says', 'style: lowercase, one short line'])
      expect(hit(t), t).toBe(true);
  });
  it('fails the card self-description said back, but not a bare 2002', () => {
    for (const t of ['this is a patient on a 2002 line.', 'a 2002 phone line', 'you are in a 2002 chat room']) expect(hit(t), t).toBe(true);
    for (const t of ['it was 2002.', 'i was here in 2002']) expect(hit(t), t).toBe(false);
  });
  it('fails the voice naming itself', () => {
    for (const t of ['this is a quiet voice on a phone line.', 'this is a calm voice.', 'you are on the phone line']) expect(hit(t), t).toBe(true);
    for (const t of ['you called.', 'this is the line.']) expect(hit(t), t).toBe(false);
  });
  it('lets every speech example on the shipped cards through', () => {
    for (const [handle, card] of Object.entries(CARDS))
      for (const m of card.matchAll(/"([^"]+)"/g)) expect(hit(m[1]), `${handle}: ${m[1]}`).toBe(false);
  });
});

describe('eval-gate --first skip list', () => {
  it('is exactly the contacts whose first reply is authored', async () => {
    const { generate } = await import('../core/case/generator.js');
    const { AUTHORED_FIRST } = await import('../shell/app/bridge.js');
    for (const seed of [0, 5]) {
      const contacts = generate(seed).contacts;
      expect(firstSkips(contacts, true)).toEqual(contacts.filter((c) => c.id in AUTHORED_FIRST).map((c) => c.handle));
      expect(firstSkips(contacts, true)).toHaveLength(1);
      expect(firstSkips(contacts, false)).toEqual([]);
    }
    expect(firstSkips(generate(0).contacts, true)).toEqual(['the-voice']);
  });
});

describe('card-check: copied card words', () => {
  const card = ['You are x, a real person in a chat room.', 'handle: x. year active: 2002. the watcher. distant, flat.', 'speech: "i was here." / "no, wrong."', 'style: lowercase, one short line, aim chat.'].join('\n');
  it('builds the word list from the card, minus words spoken in quotes', () => {
    const w = scaffoldWords(card);
    for (const x of ['distant', 'flat', 'watcher', 'lowercase', 'aim', 'chat']) expect(w.has(x), x).toBe(true);
    for (const x of ['here', 'wrong', 'was']) expect(w.has(x), x).toBe(false);
  });
  it('fails a reply made only of those words', () => {
    for (const t of ['distant', 'Distant, flat.', 'lowercase chat', 'the watcher']) expect(copiesCardWords(t, card), t).toBe(true);
  });
  it('lets a reply with any other word through, and an empty one is not a copy', () => {
    for (const t of ['i was here', 'distant night', 'no. wrong.']) expect(copiesCardWords(t, card), t).toBe(false);
    expect(copiesCardWords('', card)).toBe(false);
  });
  it('catches the measured copies on the old cards', () => {
    const old = 'You are m0xie, a real person in a chat room.\nhandle: m0xie. year active: 2002. gone since 2002. distant, flat, brief.\nspeech: "i was here."\nnever says: "hello!" / "see you soon."\nstyle: lowercase, one short line, aim chat.';
    for (const t of ['distant, flat', 'hello', 'see you soon']) expect(copiesCardWords(t, old), t).toBe(true);
  });
});

describe('card-check: minimum length', () => {
  it('fails a one-word reply', () => {
    for (const t of ['spectre', 'you.', 'hi']) expect(tooShort(t), t).toBe(true);
  });
  it('lets two words through', () => expect(tooShort('not here.')).toBe(false));
  it('lets an authored fixed line through, and only that line', () => {
    expect(tooShort('Hello.', ['hello.'])).toBe(false);
    expect(tooShort('hi', ['hello.'])).toBe(true);
  });
  it('the authored first line of the voice is allowed', async () => {
    const { AUTHORED_FIRST } = await import('../shell/app/bridge.js');
    expect(Object.values(AUTHORED_FIRST).some((l) => tooShort(l, Object.values(AUTHORED_FIRST)))).toBe(false);
  });
});
