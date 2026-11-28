import { describe, expect, it } from 'vitest';
import { ECHO_CLASSES, isSensibleSwap, pickSubstantive, wakefieldEcho } from './echo-rules.js';

const LINES = [
  'check the fax',
  'i left the window open last night',
  'what about the site?',
  'did you hear the voicemail tonight',
  'Call the line again',
  'torch042 is the ledger real',
  'hello there',
  'hi',
  'i dialled 086 971 314',
];
const SEEDS = Array.from({ length: 40 }, (_, i) => i);

describe('wakefieldEcho', () => {
  it('changes exactly one word, never none, for every line and seed', () => {
    for (const line of LINES) for (const s of SEEDS) {
      const out = wakefieldEcho([line], s)!;
      const a = line.split(/\s+/);
      const b = out.text.split(/\s+/);
      expect(b).toHaveLength(a.length);
      expect(b.filter((w, i) => w !== a[i])).toHaveLength(1);
      expect(out.text).not.toBe(line);
      expect(out.text.toLowerCase()).not.toBe(line.toLowerCase());
    }
  });

  it('is sensible: stays in the word class and keeps punctuation (words in the lexicon)', () => {
    for (const line of LINES.filter((l) => !['hello there', 'hi', 'i dialled 086 971 314'].includes(l))) for (const s of SEEDS) {
      const out = wakefieldEcho([line], s)!;
      if (out.index === -1) continue;
      expect(isSensibleSwap(line, out.text)).toBe(true);
    }
  });

  it('swaps the heaviest word: fragment media beat time and verbs', () => {
    for (const s of SEEDS) {
      expect(wakefieldEcho(['i heard the voicemail tonight'], s)!.from).toBe('voicemail');
      expect(wakefieldEcho(['i left the window open'], s)!.from).toBe('window');
    }
  });

  it('is deterministic for one seed and varies across seeds', () => {
    const line = 'check the fax';
    expect(wakefieldEcho([line], 7)).toEqual(wakefieldEcho([line], 7));
    expect(new Set(SEEDS.map((s) => wakefieldEcho([line], s)!.text)).size).toBeGreaterThan(3);
  });

  it('never touches digits, so a relay group cannot be rewritten', () => {
    for (const s of SEEDS) {
      const out = wakefieldEcho(['dial 086 then the fax'], s)!;
      expect(out.text.match(/\d+/g)).toEqual(['086']);
    }
  });

  it('never swaps in a word the line already holds', () => {
    for (const s of SEEDS) {
      const out = wakefieldEcho(['the fax and the ledger and the site'], s)!;
      const w = out.text.split(' ');
      expect(new Set(w.filter((x) => x.length > 3)).size).toBe(w.filter((x) => x.length > 3).length);
    }
  });

  it('keeps a leading capital and trailing punctuation', () => {
    const out = wakefieldEcho(['Check the Fax!'], 1)!;
    expect(out.text).toMatch(/^Check the [A-Z][a-z]+!$/);
  });

  it('uses the last substantive line, not a later one-word line', () => {
    const out = wakefieldEcho(['check the fax', 'ok'], 2)!;
    expect(out.from).toBe('fax');
    expect(pickSubstantive(['check the fax', 'ok'])).toBe('check the fax');
  });

  it('falls back to the core swap for a line with no known word, still one word', () => {
    const out = wakefieldEcho(['hello there'], 3)!;
    expect(out.index).toBeGreaterThanOrEqual(0);
    expect(out.text.split(' ').filter((w, i) => w !== ['hello', 'there'][i])).toHaveLength(1);
  });

  it('returns null for empty input', () => {
    expect(wakefieldEcho([], 0)).toBeNull();
    expect(wakefieldEcho(['   '], 0)).toBeNull();
  });
});

describe('isSensibleSwap (the definition of nonsensical)', () => {
  it('accepts a same-class swap', () => expect(isSensibleSwap('check the fax', 'check the ledger')).toBe(true));
  it('rejects a cross-class swap', () => expect(isSensibleSwap('check the fax', 'check the quiet')).toBe(false));
  it('rejects a non-word', () => expect(isSensibleSwap('check the fax', 'check the xq')).toBe(false));
  it('rejects a swap that adds a digit', () => expect(isSensibleSwap('check the fax', 'check the 314')).toBe(false));
  it('rejects a changed word count', () => expect(isSensibleSwap('check the fax', 'check fax')).toBe(false));
  it('rejects two changed words', () => expect(isSensibleSwap('check the fax', 'find the ledger')).toBe(false));
  it('rejects lost punctuation', () => expect(isSensibleSwap('check the fax!', 'check the ledger')).toBe(false));
});

describe('lexicon', () => {
  it('has no word in two classes and no digits or spaces', () => {
    const all = Object.values(ECHO_CLASSES).flat();
    expect(new Set(all).size).toBe(all.length);
    for (const w of all) expect(w).toMatch(/^[a-z]+$/);
  });
});
