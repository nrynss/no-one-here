// @vitest-environment node
import { mkdtempSync, existsSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { CARDS, REGISTER_BANNED, downloadFile, firstSkips } from './eval-gate.js';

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
  it('stay within the 120-token budget (chars as a proxy; measured with the LFM tokenizer)', () => {
    // shortcut: the real count needs the tokenizer weights, which CI lacks; recount when a card nears this size.
    for (const [handle, card] of Object.entries(CARDS)) expect(card.length, handle).toBeLessThanOrEqual(480);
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
