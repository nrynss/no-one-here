import type { FactKey } from '../case/types';
import { normalise } from './normalise';

export { normalise };

// A contract lists every accepted keyword and phrase for one fact (R4.3).
export interface Contract {
  factKey: FactKey;
  keywords: string[];
  phrases: string[];
  phoneticCodes: string[]; // used by the phonetic layer (Group 5), not here
}

function containsWhole(haystack: string, needle: string): boolean {
  if (needle === '') return false;
  return ` ${haystack} `.includes(` ${needle} `);
}

// d1 soft-parser rung. Stub: replaced by the worker-backed classifier in task 7.6.
function d1Rung(_input: string, _contracts: Contract[]): FactKey[] {
  return [];
}

// Reads facts from PLAYER input only. Never call this on cast-engine output (R4.2).
export function extractFacts(input: string, contracts: Contract[]): FactKey[] {
  const text = normalise(input);
  const found: FactKey[] = [];
  for (const c of contracts) {
    const terms = [...c.keywords, ...c.phrases].map(normalise);
    if (terms.some((t) => containsWhole(text, t)) && !found.includes(c.factKey)) {
      found.push(c.factKey);
    }
  }
  // d1 is checked only when the base layer finds nothing, and never overrides it.
  return found.length > 0 ? found : d1Rung(input, contracts);
}
