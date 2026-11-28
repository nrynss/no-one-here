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
  return found;
}

// The d1 classifier (cast.worker.ts, task 7.6): answers for one contract, or null.
export type D1Classifier = (input: string, contract: Contract) => Promise<{ factKey: FactKey; confidence: number } | null>;
export const D1_ACCEPT = 0.8; // design.md: the core accepts d1 results at or above this

// Soft rung. Runs only when the base layer finds nothing, and never overrides it. d1 is asked
// about one contract at a time and a result counts only if it names that contract's own fact key,
// so it can never add a fact the contracts do not already allow.
export async function extractFactsSoft(
  input: string,
  contracts: Contract[],
  classify: D1Classifier,
): Promise<FactKey[]> {
  const base = extractFacts(input, contracts);
  if (base.length > 0) return base;
  const found: FactKey[] = [];
  for (const c of contracts) {
    const r = await classify(input, c);
    if (r && r.factKey === c.factKey && r.confidence >= D1_ACCEPT && !found.includes(c.factKey)) found.push(c.factKey);
  }
  return found;
}
