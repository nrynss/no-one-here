// Proves horror-tone rule 8 against the real GameCore: a player who only ever types text that matches
// no contract still gets every fragment, within NUDGE_FRAGMENT_AT turns per gate.
import type { CaseGraph, SaveState } from '../case/types.js';
import { GameCore, NUDGE_FRAGMENT_AT } from '../contracts/index.js';

/** Text no contract matches, and a keyword line that only repeats the greeting: both must reach every fragment. */
export const LADDER_INPUTS = ['zzz qqq', 'hello, is anyone here?'];

export function solveWithLadder(graph: CaseGraph): { turns: number } {
  let worst = 0;
  for (const input of LADDER_INPUTS) worst = Math.max(worst, play(graph, input));
  return { turns: worst };
}

function play(graph: CaseGraph, input: string): number {
  const now = '2000-01-01T00:00:00.000Z';
  const state: SaveState = { seed: graph.seed, unlockedFragments: [], shownFacts: [], contactStates: {}, currentBeat: 1, endingReached: null, createdAt: now, updatedAt: now };
  const core = new GameCore(graph, state);
  const limit = graph.gates.length * NUDGE_FRAGMENT_AT;
  let turns = 0;
  while (core.state.unlockedFragments.length < graph.fragments.length) {
    if (turns >= limit) throw new Error(`ladder: seed ${graph.seed} still has locked fragments after ${turns} turns of "${input}"`);
    core.submit(input);
    turns++;
  }
  return turns;
}
