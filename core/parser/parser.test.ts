import { describe, expect, it } from 'vitest';
import { extractFacts, extractFactsSoft, type Contract } from './index';
import { normalise } from './normalise';

const contracts: Contract[] = [
  { factKey: 'group-314', keywords: ['314'], phrases: ['group three one four'], phoneticCodes: [] },
  { factKey: 'relay', keywords: ['relay'], phrases: ['back to front', '086-971-314'], phoneticCodes: [] },
];

describe('normalise', () => {
  it('lowercases and trims', () => expect(normalise('  HELLO  ')).toBe('hello'));
  it('handles all-caps', () => expect(normalise('BACK TO FRONT')).toBe('back to front'));
  it('strips trailing punctuation', () => expect(normalise('relay!?...')).toBe('relay'));
  it('collapses mixed whitespace', () => expect(normalise('back \t to\n\n front')).toBe('back to front'));
  it('keeps hyphens inside codes', () => expect(normalise('086-971-314.')).toBe('086-971-314'));
  it('drops stray hyphens', () => expect(normalise('- hi -- there -')).toBe('hi there'));
  it('returns empty for punctuation only', () => expect(normalise(' ?! ')).toBe(''));
});

describe('extractFacts', () => {
  it('accepts every listed keyword and phrase', () => {
    for (const c of contracts) {
      for (const t of [...c.keywords, ...c.phrases]) {
        expect(extractFacts(t, contracts)).toContain(c.factKey);
      }
    }
  });
  it('accepts listed terms in noisy input', () => {
    expect(extractFacts('  It was BACK   to front, wasn\'t it?', contracts)).toEqual(['relay']);
  });
  it('rejects unlisted input', () => {
    for (const s of ['', 'hello', 'back to', 'relays', '3140', 'front back to']) {
      expect(extractFacts(s, contracts)).toEqual([]);
    }
  });
  it('returns each fact once, in contract order', () => {
    expect(extractFacts('relay relay 314', contracts)).toEqual(['group-314', 'relay']);
  });
});

describe('extractFactsSoft (d1 rung)', () => {
  const contracts: Contract[] = [
    { factKey: 'greeting', keywords: ['hello'], phrases: [], phoneticCodes: [] },
    { factKey: 'site-pointer', keywords: ['site'], phrases: [], phoneticCodes: [] },
  ];

  it('is not asked when the base layer already found a fact', async () => {
    let asked = 0;
    const r = await extractFactsSoft('hello there', contracts, async () => (asked++, { factKey: 'site-pointer', confidence: 0.99 }));
    expect(r).toEqual(['greeting']);
    expect(asked).toBe(0);
  });

  it('accepts a confident answer for the contract it was asked about', async () => {
    const r = await extractFactsSoft('howdy', contracts, async (_i, c) =>
      c.factKey === 'greeting' ? { factKey: 'greeting', confidence: 0.9 } : null,
    );
    expect(r).toEqual(['greeting']);
  });

  it('rejects low confidence', async () => {
    const r = await extractFactsSoft('howdy', contracts, async (_i, c) => ({ factKey: c.factKey, confidence: 0.79 }));
    expect(r).toEqual([]);
  });

  it('rejects a fact key that is not the contract it was asked about', async () => {
    const r = await extractFactsSoft('howdy', contracts, async () => ({ factKey: 'invented-fact', confidence: 0.99 }));
    expect(r).toEqual([]);
  });
});
