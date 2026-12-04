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
    cue: 'a fax came through. open it, then tell {ally} the group.',
    hints: ['the fax is in the INBOX, on the FAX tab. open it.', 'read the fax. one group is printed on it. tell {ally} which.'],
  },
  email: {
    cue: 'a message came through. open it, then tell {ally} the group in it.',
    hints: ['the message is in the INBOX, in the message list. open it.', 'read the message through. tell {ally} the group in it.'],
  },
  chat: {
    cue: 'a message came through. open it, then tell {ally} the group in it.',
    hints: ['the message is in the INBOX. open it.', 'read the message through. tell {ally} the group in it.'],
  },
  archive: {
    cue: 'a page is up in the archive. open it, then tell {ally} the group.',
    hints: ['a page is waiting in the ARCHIVE. open it.', 'read the page through. tell {ally} the group you find.'],
  },
  dialer: {
    cue: 'a call log came through. open it, then tell {ally} the group.',
    hints: ['the call log is in the INBOX. open it.', 'tell {ally} the group in the log.'],
  },
};

/** F3-style pages hide the group in the page source. The hint may say so, never what is in it. */
const SOURCE_PAGE: [string, string] = ['the case files page is in the ARCHIVE. open it.', 'view the page source. tell {ally} the group you find.'];

/** The contact the player tells: the ally, the first contact. Authored texts hold the {ally} mark. */
export const fillAlly = (x: string, graph: CaseGraph): string => x.replaceAll('{ally}', graph.contacts[0]?.handle ?? 'them');
const withAlly = (t: Texts, graph: CaseGraph): Texts => ({ cue: fillAlly(t.cue, graph), hints: t.hints.map((h) => fillAlly(h, graph)) });

function textsFor(graph: CaseGraph, f: Fragment): Texts {
  return withAlly(rawTextsFor(graph, f), graph);
}

function rawTextsFor(graph: CaseGraph, f: Fragment): Texts {
  if (graph.seed === WAKEFIELD_SEED) {
    const w = (wakefield as unknown as Record<string, Texts>)[f.id];
    if (w) return w;
  }
  const g = GENERIC[f.medium];
  if (f.medium === 'archive' && /view-source/i.test(f.value)) return { cue: 'the case files are on the site. open the page, view its source, then tell {ally} the group.', hints: SOURCE_PAGE };
  return g;
}

export const cueFor = (graph: CaseGraph, f: Fragment): string => textsFor(graph, f).cue;

/** Rung 1 names the place, rung 2 narrows inside it. */
export const hintText = (graph: CaseGraph, f: Fragment, rung: 1 | 2): string => textsFor(graph, f).hints[rung - 1]!;

/** Every authored string this module can return (for the tests). */
export function allGuidedTexts(): string[] {
  const out: string[] = [];
  for (const t of [...Object.values(GENERIC), ...Object.values(wakefield as unknown as Record<string, Texts>), { cue: '', hints: SOURCE_PAGE }]) out.push(t.cue, ...t.hints);
  out.push('the case files are on the site. open the page, view its source, then tell {ally} the group.');
  return out.filter(Boolean);
}
