import { describe, expect, it } from 'vitest';
import { generate } from '../case/generator';
import { buildPhoneticIndex, matchPhonetic } from './phonetic';

// Case terms: the handle words of the three human contacts ("m0xie" is read as "moxie").
function caseTerms(seed: number): string[] {
  return generate(seed)
    .contacts.filter((c) => c.id !== 'voice')
    .map((c) => c.handle.replace(/0/g, 'o').replace(/1/g, 'i').replace(/\d/g, ''));
}

// A mishearing that keeps the sound: double the second letter.
const doubled = (w: string): string => w.slice(0, 2) + w[1] + w.slice(2);

describe('phonetic index', () => {
  it('matches a plain spoken term', () => {
    const idx = buildPhoneticIndex(['torch', 'ember']);
    expect(matchPhonetic('hi torch', idx)).toEqual(['torch']);
    expect(matchPhonetic('nothing here', idx)).toEqual([]);
  });

  for (let seed = 0; seed <= 9; seed++) {
    it(`seed ${seed}: each term matches itself and its neighbours, and no other term`, () => {
      const terms = caseTerms(seed);
      const idx = buildPhoneticIndex(terms);
      for (const t of terms) {
        expect(matchPhonetic(t, idx)).toEqual([t]);
        expect(matchPhonetic(doubled(t), idx)).toEqual([t]);
      }
    });
  }
});
