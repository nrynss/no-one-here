import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { ECHO_CLASSES, isSensibleSwap, pickSubstantive, wakefieldEcho } from './echo-rules.js';

const LINES = [
  'check the fax',
  'i left the window open last night',
  'what about the site?',
  'did you hear the voicemail tonight',
  'Call the line again',
  'torch042 is the ledger real',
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
    for (const line of LINES) for (const s of SEEDS) {
      const out = wakefieldEcho([line], s)!;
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

  it('has no generic fallback: lines with no swappable word give null, never a nonsense swap', () => {
    for (const line of ['who are me', 'i dont know', 'dial 086', 'hi', '086 971 314', 'hello there', '1 2 3', '...', 'no one is here']) {
      for (const s of SEEDS) expect(wakefieldEcho([line], s), line).toBeNull();
    }
  });

  it('digit and relay-group lines are never changed, alone or mixed', () => {
    for (const s of SEEDS) {
      expect(wakefieldEcho(['086 971 314'], s)).toBeNull();
      expect(wakefieldEcho(['086-971-314'], s)).toBeNull();
      const out = wakefieldEcho(['086 971 314 the fax'], s)!;
      expect(out.text.split(' ').slice(0, 3)).toEqual(['086', '971', '314']);
    }
  });

  it('a one-word line is swapped only for a same-class word, else null', () => {
    for (const s of SEEDS) {
      expect(wakefieldEcho(['hi'], s)).toBeNull();
      const out = wakefieldEcho(['fax'], s)!;
      expect(isSensibleSwap('fax', out.text)).toBe(true);
    }
  });

  it('skips a later unusable line and echoes the last usable one', () => {
    expect(wakefieldEcho(['check the fax', 'who are you', '086'], 1)!.from).toBe('fax');
  });

  it('closed-set words swap inside their set (pronoun, owner, adverb)', () => {
    expect(wakefieldEcho(['she never answers'], 0)).not.toBeNull();
    for (const s of SEEDS) {
      const out = wakefieldEcho(['my phone is quiet'], s)!;
      expect(isSensibleSwap('my phone is quiet', out.text)).toBe(true);
    }
  });

  it('property: for any input the result is null or exactly one same-class word different, digits untouched', () => {
    const alphabet = ['fax', 'Fax,', 'the', 'who', 'are', 'you', '086', '971', '314', 'hi', 'she', 'my', 'window', 'left', '!', '...', "don't", 'tonight', '', ' '];
    fc.assert(
      fc.property(fc.array(fc.array(fc.constantFrom(...alphabet), { maxLength: 7 }).map((w) => w.join(' ')), { maxLength: 4 }), fc.integer({ min: 0, max: 1000 }), (inputs, seed) => {
        const out = wakefieldEcho(inputs, seed);
        if (out === null) return true;
        const candidates = inputs.map((l) => l.trim()).filter((l) => l.length > 0 && l.split(/\s+/)[out.index] === out.from);
        if (candidates.length === 0) return false;
        const line = candidates.find((l) => l.split(/\s+/).length === out.text.split(/\s+/).length && l.split(/\s+/).filter((w, k) => w !== out.text.split(/\s+/)[k]).length === 1) ?? candidates[0]!;
        const a = line.split(/\s+/);
        const b = out.text.split(/\s+/);
        return b.length === a.length && b.filter((w, i) => w !== a[i]).length === 1 && isSensibleSwap(line, out.text) && !/\d/.test(out.to);
      }),
      { numRuns: 500 },
    );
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
