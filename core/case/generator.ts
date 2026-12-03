import type { CaseGraph, Contact, Fragment } from './types.js';
import { seed as makePrng, type PRNG } from './prng.js';
import { solve, UnsolvableCaseError } from '../solver/index.js';
import { cueFor } from '../guided/hints.js';
import { cardPathFor, voiceForRole } from './seeds/wakefield/cards.js';
import { NIGHT_DESK, nightDesk } from './seeds/night-desk/case.js';

export { UnsolvableCaseError };

type Medium = Fragment['medium'];
type Rule = 'reverse' | 'forward' | 'alphabetic';

const MEDIA: Medium[] = ['chat', 'email', 'fax', 'archive', 'dialer'];
const RULES: Rule[] = ['reverse', 'forward', 'alphabetic'];
const ALLY = ['torch', 'ember', 'lantern', 'wick'];
const WATCHER = ['spectre', 'warden', 'shade', 'lurker'];
const GONE = ['m0xie', 'v1xen', 'n0va', 'k1ra'];

const RULE_CLUE: Record<Rule, string> = {
  reverse: 'read them back to front',
  forward: 'read them in printed order',
  alphabetic: 'read them in alphabetical order of the medium',
};

function contact(role: 'ally' | 'watcher' | 'gone' | 'voice', handle: string): Contact {
  // Voices come from seeds/wakefield/voices.json; the card path is where resolveCard finds the text.
  return { id: role, handle, voiceId: voiceForRole(role), cardPath: cardPathFor(handle) };
}

function build(seedN: number, groups: [string, string, string], media: [Medium, Medium, Medium], rule: Rule, handles: [string, string, string]): CaseGraph {
  const [g1, g2, g3] = groups; // F1, F2, F3 groups (ledger print order FAX/LINE/SITE)
  const ordered =
    rule === 'reverse'
      ? [g3, g2, g1]
      : rule === 'forward'
        ? [g1, g2, g3]
        : [
            [g1, media[0]],
            [g2, media[1]],
            [g3, media[2]],
          ]
            .sort((a, b) => a[1]!.localeCompare(b[1]!))
            .map((p) => p[0]!);
  const fragments: Fragment[] = [
    {
      id: 'F1',
      medium: media[0],
      value: `Ledger, Operations Log. Group ${g1}. Recovery list: 1. FAX / 2. LINE / 3. SITE. Note: "${RULE_CLUE[rule]} - she always did."`,
      verified: true,
    },
    { id: 'F2', medium: media[1], value: `"second group" voicemail: ${g2.split('').join('... ')}... she's still on the line. Group ${g2}.`, verified: false },
    { id: 'F3', medium: media[2], value: `case-files page, view-source comment: group ${g3}.`, verified: true },
  ];
  const graph: CaseGraph = {
    seed: seedN,
    fragments,
    gates: [
      { id: 'G1', requiredFacts: ['greeting'], unlocksFragment: 'F1', hint1: 'Say hello to the ally.', hint2: 'Tell them you are here.', solution: `hi ${handles[0]}, i'm here` },
      { id: 'G2', requiredFacts: ['found:F1'], unlocksFragment: 'F2', hint1: 'Wait. The line will ring.', hint2: 'Keep working the first group.', solution: 'report the first group to the ally' },
      { id: 'G3', requiredFacts: ['where-kept', 'found:F2'], unlocksFragment: 'F3', hint1: 'Ask where the case file is kept.', hint2: 'View the page source.', solution: `${handles[0]}, where is the case file kept?` },
    ],
    contacts: [contact('ally', handles[0]), contact('watcher', handles[1]), contact('gone', handles[2]), contact('voice', 'the-voice')],
    relayCode: ordered.join('-'),
    endings: [{ id: 'escape' }, { id: 'long-night' }, { id: 'unfinished' }],
  };
  for (const f of graph.fragments) f.cue = cueFor(graph, f);
  return graph;
}

function wakefield(): CaseGraph {
  const g = build(0, ['314', '971', '086'], ['fax', 'chat', 'archive'], 'reverse', ['torch042', 'spectre', 'm0xie']);
  return g;
}

function random(seedN: number, derived: number): CaseGraph {
  const r: PRNG = makePrng(derived);
  const digits = (): string => Array.from({ length: 3 }, () => r.nextInt(10)).join('');
  const groups: [string, string, string] = [digits(), digits(), digits()];
  const pool = [...MEDIA];
  const media = [0, 1, 2].map(() => pool.splice(r.nextInt(pool.length), 1)[0]!) as [Medium, Medium, Medium];
  const rule = RULES[r.nextInt(RULES.length)]!;
  const h = (list: string[]): string => `${list[r.nextInt(list.length)]!}${String(r.nextInt(1000)).padStart(3, '0')}`;
  return build(seedN, groups, media, rule, [h(ALLY), h(WATCHER), h(GONE)]);
}

/** Wakefield (seed 0) and the random seeds by default; 'night-desk' is the authored episode 2 case. */
export function generate(seedN: number, caseId: string = 'wakefield'): CaseGraph {
  if (!Number.isSafeInteger(seedN)) throw new RangeError(`seed must be an integer, got ${seedN}`);
  if (caseId !== 'wakefield' && caseId !== NIGHT_DESK) throw new RangeError(`unknown case ${caseId}`);
  const graph = caseId === NIGHT_DESK ? nightDesk() : seedN === 0 ? wakefield() : random(seedN, seedN);
  graph.seed = seedN;
  solve(graph); // throws UnsolvableCaseError if the case cannot be solved
  return graph;
}
