// Cues and hints for each fragment. Generic text comes from Fragment.medium, so every seed works
// (media are shuffled). Wakefield (seed 0) overrides it with authored text in seeds/wakefield/hints.json.
// Nothing here may hold a digit, the hidden-page text, or an ordering rule: tests check every string.
import type { CaseGraph, Fragment } from '../case/types.js';
import wakefield from '../case/seeds/wakefield/hints.json' with { type: 'json' };

export const WAKEFIELD_SEED = 0;

interface Texts {
  cue: string;
  hints: readonly [string, string] | string[];
}

const GENERIC: Record<Fragment['medium'], Texts> = {
  fax: {
    cue: 'a fax came through. tell them to open it and say what group it shows.',
    hints: ['the fax is in the INBOX, on the FAX tab. open it.', 'read the fax. one group is printed on it. tell your contact which.'],
  },
  email: {
    cue: 'a message came through. tell them to open it and say what group it gives.',
    hints: ['the message is in the INBOX, on the MAIL tab. open it.', 'read the message through. tell your contact the group in it.'],
  },
  chat: {
    cue: 'a voicemail came through. tell them to listen and say what group it gives.',
    hints: ['the voicemail is in the INBOX. open the message and listen.', 'the message has a transcript if you cannot hear it. tell your contact the group.'],
  },
  archive: {
    cue: 'a page is up in the archive. tell them to open it and say what group it gives.',
    hints: ['a page is waiting in the ARCHIVE. open it.', 'read the page through. tell your contact the group you find.'],
  },
  dialer: {
    cue: 'the dialer log has an entry. tell them to read it and say what group it shows.',
    hints: ['the DIALER log has an entry. read it.', 'tell your contact the group in the log.'],
  },
};

/** F3-style pages hide the group in the page source. The hint may say so, never what is in it. */
const SOURCE_PAGE: [string, string] = ['the case files page is in the ARCHIVE. open it.', 'view the page source. tell your contact the group you find.'];

function textsFor(graph: CaseGraph, f: Fragment): Texts {
  if (graph.seed === WAKEFIELD_SEED) {
    const w = (wakefield as unknown as Record<string, Texts>)[f.id];
    if (w) return w;
  }
  const g = GENERIC[f.medium];
  if (f.medium === 'archive' && /view-source/i.test(f.value)) return { cue: 'the case files are on the site. tell them to open the page and look at its source.', hints: SOURCE_PAGE };
  return g;
}

export const cueFor = (graph: CaseGraph, f: Fragment): string => textsFor(graph, f).cue;

/** Rung 1 names the place, rung 2 narrows inside it. */
export const hintText = (graph: CaseGraph, f: Fragment, rung: 1 | 2): string => textsFor(graph, f).hints[rung - 1]!;

/** Every authored string this module can return (for the tests). */
export function allGuidedTexts(): string[] {
  const out: string[] = [];
  for (const t of [...Object.values(GENERIC), ...Object.values(wakefield as unknown as Record<string, Texts>), { cue: '', hints: SOURCE_PAGE }]) out.push(t.cue, ...t.hints);
  out.push('the case files are on the site. tell them to open the page and look at its source.');
  return out.filter(Boolean);
}
