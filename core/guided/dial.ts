// The nine dialer slots. A group lands in the slot it has in the relay code, once the player has
// FOUND its fragment (reported it). Delivery alone never fills a slot.
import type { CaseGraph, Fragment } from '../case/types.js';

/** The 3-digit group a fragment carries; the solver reads it the same way. */
export function groupOf(f: Fragment): string | null {
  return /\b(\d{3})\b/.exec(f.value)?.[1] ?? null;
}

export function dialDigits(graph: CaseGraph, found: readonly string[]): (string | null)[] {
  const slots: (string | null)[] = Array(9).fill(null);
  const groups = graph.relayCode.split('-');
  const used = new Set<number>();
  for (const f of graph.fragments) {
    if (!found.includes(f.id)) continue;
    const g = groupOf(f);
    const at = groups.findIndex((x, i) => x === g && !used.has(i));
    if (at < 0) continue;
    used.add(at);
    [...g!].forEach((d, k) => (slots[at * 3 + k] = d));
  }
  return slots;
}
