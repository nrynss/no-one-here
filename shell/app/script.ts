// Authored text and the pure helpers that place fragments on screen. Authored lines are not model
// output, so they do not pass the stream filter. They must not hold the whole relay code as digits:
// the readback spells each digit out, one group at a time (see readback()).
import type { CaseGraph, Fragment } from '../../core/case/types.js';
import type { EmailItem, FaxItem } from '../panels/inbox/types.js';
import type { ChatAction, Cue } from './guided-types.js';
import type { Medium } from './nudges.js';
import { ARCHIVE_F3_URL, ARCHIVE_F3_URL_ND, FAX_F1, FAX_F1_ND, FICTION_HOST, GENERATED_BASE, isNightDesk, WAKEFIELD_SEED } from './artefacts.js';
import nightDeskNudges from '../../core/case/seeds/night-desk/nudges.json' with { type: 'json' };
import { VOICEMAIL_EMAIL, voicemailFor } from './voicemail.js';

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
export function readback(code: string, caseId?: string): string {
  const groups = code.split('-').map((g) => [...g].map((d) => WORDS[Number(d)]).join(' '));
  // The Night Desk's voice reads it plain: no "thank you for calling", no second scare (spec FA6).
  return isNightDesk(caseId) ? `${groups.join('... ')}.` : `${groups.join('... ')}. yes. you're the one who called.`;
}

export const REVEAL_LINES = [
  "they worked it out in 2002. it was never somewhere else. it was learning from them.",
  "they didn't leave. we kept their names on.",
  'now it is learning from you.',
];

/** The four reveal lines of the Night Desk (night-desk/nudges.json), or Wakefield's three. */
export const revealLinesFor = (caseId?: string): string[] => (isNightDesk(caseId) ? [...nightDeskNudges.reveal] : REVEAL_LINES);


// The group reader and the dialer slots live in core/guided/dial.ts. Callers pass the FOUND ids.
export { dialDigits, groupOf } from '../../core/guided/dial.js';

export const allDigits = (slots: readonly (string | null)[]): boolean => slots.every((d) => d !== null);

export function emailFor(f: Fragment): EmailItem {
  return { id: `frag-${f.id}`, from: 'ledger@thehum.invalid', date: '11:41 PM', subject: `Recovered: ${f.id}`, body: f.value, unread: true };
}

/** The authored fax scan for WAKEFIELD's F1; every other fax is text only (its image is not shipped). */
export function faxFor(f: Fragment, seed: number, caseId?: string): FaxItem {
  const imageSrc = f.id === 'F1' && isNightDesk(caseId) ? FAX_F1_ND : seed === WAKEFIELD_SEED && f.id === 'F1' ? FAX_F1 : `${GENERATED_BASE}fax-${f.id.toLowerCase()}.png`;
  return { id: `frag-${f.id}`, title: `FAX ${f.id}`, sender: 'unknown', date: '2002-03-14', imageSrc, alt: f.value, unread: true };
}

/** The archive page for a fragment: WAKEFIELD's F3 is authored; other pages are not shipped and show as dead links. */
export const archiveUrlFor = (f: Fragment, seed: number, caseId?: string): string =>
  f.id === 'F3' && isNightDesk(caseId) ? ARCHIVE_F3_URL_ND : seed === WAKEFIELD_SEED && f.id === 'F3' ? ARCHIVE_F3_URL : `${FICTION_HOST}/generated/case-files-${f.id.toLowerCase()}.html`;

/**
 * Where a delivered fragment lands, as the word a contact says. Every fragment has a home the player can open:
 * a fax, the archive, the voicemail (case 0's F2), or a mail in the INBOX (email, and a chat or dialer fragment on a
 * random seed, which has no sound or log of its own). So the cue never says "voicemail" for a seed with no voicemail.
 */
export function mediumOf(graph: CaseGraph, f: Fragment): Medium {
  if (voicemailFor(graph.seed, f, graph.caseId)) return 'voicemail';
  return f.medium === 'fax' || f.medium === 'archive' ? f.medium : 'mail';
}

/** The strip cue for a delivered fragment. `text` is the fragment's own cue: digit-free, no hidden-page text. */
export function cueOf(graph: CaseGraph, f: Fragment): Cue {
  const m = mediumOf(graph, f);
  const itemId = m === 'voicemail' ? VOICEMAIL_EMAIL.id : m === 'archive' ? archiveUrlFor(f, graph.seed, graph.caseId) : `frag-${f.id}`;
  return { lead: f.id, kind: m === 'mail' ? 'mail' : m, itemId, text: f.cue ?? '' };
}

const CONFIRM_WORD = { fax: 'Fax', archive: 'Archive', voicemail: 'Voicemail', mail: 'Mail' } as const;

/** The dialer's one-line confirmation: names the evidence that earned the group, never a digit or a slot. */
export function confirmLineOf(graph: CaseGraph, f: Fragment): string {
  return `${CONFIRM_WORD[mediumOf(graph, f) as keyof typeof CONFIRM_WORD]} group confirmed`;
}

/** The "Open ..." chip that goes under the contact's line about this fragment. */
export function openActionOf(graph: CaseGraph, f: Fragment): ChatAction {
  const m = mediumOf(graph, f);
  const id = cueOf(graph, f).itemId;
  if (m === 'fax') return { label: 'Open fax', kind: 'fax', id };
  if (m === 'archive') return { label: 'Open archive', kind: 'archive', id };
  return { label: m === 'voicemail' ? 'Open voicemail' : 'Open mail', kind: 'mail', id };
}
