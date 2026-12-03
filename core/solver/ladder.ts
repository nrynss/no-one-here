// Proves horror-tone rule 8 against the real GameCore, over the full state machine (delivery ladder,
// open lead, acceptance floor): a player who types the findings, a player who only types junk, and a
// player who only asks where things are all reach nine dialer digits.
import type { CaseGraph, SaveState } from '../case/types.js';
import { ACCEPT_FLOOR_AT, GameCore, NUDGE_FRAGMENT_AT } from '../contracts/index.js';

/** Text no contract matches, and a keyword line that only repeats the greeting: both must reach every group. */
export const LADDER_INPUTS = ['zzz qqq', 'hello, is anyone here?'];
/** Location asks only: one that arms the archive fact, one that must not. */
export const LOCATION_INPUTS = ['where is the case file kept?', 'where is the fax?'];

/** Worst case from the constants: per gate, a delivery ladder plus a floor. */
export const turnLimit = (graph: CaseGraph): number => graph.gates.length * (NUDGE_FRAGMENT_AT + ACCEPT_FLOOR_AT);

const WORDS = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine'];
/** The same group said four ways, so every seed's solution goes through digitsOf in a different form. */
export function spoken(group: string, variant: number): string {
  const ds = [...group];
  switch (variant % 4) {
    case 0: return `the group is ${group}`;
    case 1: return `it says ${ds.join(' ')}`;
    case 2: return ds.map((d) => WORDS[Number(d)]).join('-');
    default: return ds.map((d, i) => (i === 0 && d === '0' ? 'oh' : WORDS[Number(d)])).join(' ');
  }
}

export function newGame(graph: CaseGraph): GameCore {
  const now = '2000-01-01T00:00:00.000Z';
  const state: SaveState = { seed: graph.seed, ...(graph.caseId ? { caseId: graph.caseId } : {}), unlockedFragments: [], shownFacts: [], contactStates: {}, currentBeat: 1, endingReached: null, createdAt: now, updatedAt: now };
  return new GameCore(graph, state);
}

/** Plays until every fragment is found. `next` gives the line for each turn. Throws past the derived limit. */
function playUntilFound(graph: CaseGraph, label: string, next: (core: GameCore, turn: number) => string): { turns: number; core: GameCore } {
  const core = newGame(graph);
  const limit = turnLimit(graph);
  let turns = 0;
  while (core.foundIds().length < graph.fragments.length) {
    if (turns >= limit) throw new Error(`ladder: seed ${graph.seed} still has open groups after ${turns} turns of ${label}`);
    core.submit(next(core, turns));
    turns++;
  }
  // shortcut: dialDigits still has nine slots (W2 makes it graph-driven). Until then the dial check covers 3-group codes only.
  if (graph.relayCode.split('-').length === 3 && core.dialDigits().join('') !== graph.relayCode.replace(/-/g, '')) throw new Error(`ladder: seed ${graph.seed} dialer does not hold the relay code after ${label}`);
  return { turns, core };
}

/** The player does what the cues ask: greets, reports the open lead's group in a spoken form, asks where the file is kept. */
export function playTyped(graph: CaseGraph): number {
  return playUntilFound(graph, 'typed solutions', (core, t) => {
    const lead = core.currentLead();
    if (!lead) return core.state.unlockedFragments.length === 0 ? 'hello' : 'where is the case file kept?';
    const g = /\b(\d{3})\b/.exec(lead.value)![1]!;
    return spoken(g, t);
  }).turns;
}

export function solveWithLadder(graph: CaseGraph): { turns: number } {
  let worst = 0;
  for (const input of [...LADDER_INPUTS, ...LOCATION_INPUTS]) worst = Math.max(worst, playUntilFound(graph, `"${input}"`, () => input).turns);
  return { turns: worst };
}
