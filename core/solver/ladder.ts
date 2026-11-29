// Proves horror-tone rule 8 against the real GameCore: a player who only ever types text that matches
// no contract still gets every fragment, within NUDGE_FRAGMENT_AT turns per gate.
import type { CaseGraph, SaveState } from '../case/types.js';
import { GameCore, NUDGE_FRAGMENT_AT } from '../contracts/index.js';

export function solveWithLadder(graph: CaseGraph): { turns: number } {
  const now = '2000-01-01T00:00:00.000Z';
  const state: SaveState = { seed: graph.seed, unlockedFragments: [], shownFacts: [], contactStates: {}, currentBeat: 1, endingReached: null, createdAt: now, updatedAt: now };
  const core = new GameCore(graph, state);
  const limit = graph.gates.length * NUDGE_FRAGMENT_AT;
  let turns = 0;
  while (core.state.unlockedFragments.length < graph.fragments.length) {
    if (turns >= limit) throw new Error(`ladder: seed ${graph.seed} still has locked fragments after ${turns} turns of text no contract matches`);
    core.submit('zzz qqq');
    turns++;
  }
  return { turns };
}
