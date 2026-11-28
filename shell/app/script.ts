// Authored text and the pure helpers that place fragments on screen. Authored lines are not model
// output, so they do not pass the stream filter. They must not hold the whole relay code as digits:
// the readback spells each digit out, one group at a time (see readback()).
import type { CaseGraph, Fragment } from '../../core/case/types.js';
import type { EmailItem, FaxItem } from '../panels/inbox/types.js';

export const COLD_OPEN_EMAIL: EmailItem = {
  id: 'beat1-cold-open',
  from: 'unknown@thehum.invalid',
  date: '11:58 PM',
  subject: '(no subject)',
  body: 'you opened the client.\nthe line was open the whole time.\n\nstay on it.',
  unread: true,
};

const WORDS = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine'];

/**
 * The voice reads the relay code back (bible beat 8): "zero eight six... nine seven one... three one four."
 * Digits are spelled as words, so the phone rewrite (any run of 7+ digits) has nothing to catch, and the
 * code still reaches the player. The player also sees it in the dialer slots.
 */
export function readback(code: string): string {
  const groups = code.split('-').map((g) => [...g].map((d) => WORDS[Number(d)]).join(' '));
  return `${groups.join('... ')}. yes. you're the one who called.`;
}

export const REVEAL_LINES = [
  "they worked it out in 2002. it was never somewhere else. it was learning from them.",
  "they didn't leave. we kept their names on.",
  'now it is learning from you.',
];

export const FINAL_LINE = 'the line is closed.';

/** The 3-digit group a fragment carries; the solver reads it the same way. */
export function groupOf(f: Fragment): string | null {
  return /\b(\d{3})\b/.exec(f.value)?.[1] ?? null;
}

/** Nine dialer slots. A group lands in the slot it has in the relay code, once its fragment is unlocked. */
export function dialDigits(graph: CaseGraph, unlocked: readonly string[]): (string | null)[] {
  const slots: (string | null)[] = Array(9).fill(null);
  const groups = graph.relayCode.split('-');
  const used = new Set<number>();
  for (const f of graph.fragments) {
    if (!unlocked.includes(f.id)) continue;
    const g = groupOf(f);
    const at = groups.findIndex((x, i) => x === g && !used.has(i));
    if (at < 0) continue;
    used.add(at);
    [...g!].forEach((d, k) => (slots[at * 3 + k] = d));
  }
  return slots;
}

export const allDigits = (slots: readonly (string | null)[]): boolean => slots.every((d) => d !== null);

export function emailFor(f: Fragment): EmailItem {
  return { id: `frag-${f.id}`, from: 'ledger@thehum.invalid', date: '11:41 PM', subject: `Recovered: ${f.id}`, body: f.value, unread: true };
}

export function faxFor(f: Fragment): FaxItem {
  return { id: `frag-${f.id}`, title: `FAX ${f.id}`, sender: 'unknown', date: '2002-03-14', imageSrc: `/artefacts/fax/${f.id.toLowerCase()}.png`, alt: f.value, unread: true };
}

export const archiveUrlFor = (f: Fragment): string => `http://archive.thehum.invalid/case-files/${f.id.toLowerCase()}.html`;
