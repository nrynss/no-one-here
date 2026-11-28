import DoubleMetaphone from 'natural/lib/natural/phonetics/double_metaphone.js';
import { normalise } from './normalise';

// Deep import: the package root pulls in every natural module (fs, net).
const dm = new DoubleMetaphone();

export interface PhoneticIndex {
  byCode: Map<string, Set<string>>; // code -> case terms that own it
}

function codes(word: string): string[] {
  const [a, b] = dm.process(word);
  return [a, b].filter((c, i, all) => c !== '' && all.indexOf(c) === i);
}

const words = (s: string): string[] => normalise(s).split(' ').filter(Boolean);

export function buildPhoneticIndex(terms: string[]): PhoneticIndex {
  const byCode = new Map<string, Set<string>>();
  for (const term of terms) {
    for (const w of words(term)) {
      for (const c of codes(w)) {
        if (!byCode.has(c)) byCode.set(c, new Set());
        byCode.get(c)!.add(term);
      }
    }
  }
  return { byCode };
}

// Returns the case terms whose codes match any word of the heard text.
export function matchPhonetic(heard: string, index: PhoneticIndex): string[] {
  const hit = new Set<string>();
  for (const w of words(heard)) {
    for (const c of codes(w)) for (const t of index.byCode.get(c) ?? []) hit.add(t);
  }
  return [...hit];
}
