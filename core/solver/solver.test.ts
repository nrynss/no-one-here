import { describe, it, expect } from 'vitest';
import { generate } from '../case/generator.js';
import { solve, UnsolvableCaseError } from './index.js';
import { solveWithLadder } from './ladder.js';

describe('solver', () => {
  it('passes seeds 0-99', () => {
    for (let s = 0; s < 100; s++) expect(solve(generate(s)).passed).toBe(true);
  });

  it('has no soft-locks for seeds 0-9', () => {
    for (let s = 0; s < 10; s++) {
      const r = solve(generate(s));
      expect(r.softLocks).toHaveLength(0);
      expect(r.reachesEnding).toBe(true);
      expect(r.states.length).toBeGreaterThan(0);
      for (const st of r.states) expect(st.transitions.length).toBeGreaterThan(0);
    }
  });

  it('reports a soft-lock when a gate can never be reached', () => {
    const g = generate(1);
    g.gates[2]!.requiredFacts = ['never'];
    try {
      solve(g);
      expect.unreachable();
    } catch (e) {
      expect(e).toBeInstanceOf(UnsolvableCaseError);
      expect((e as UnsolvableCaseError).report!.softLocks.length).toBeGreaterThan(0);
    }
  });

  it('fails when the case has no ending', () => {
    const g = generate(1);
    g.endings = [];
    expect(() => solve(g)).toThrow(UnsolvableCaseError);
  });

  it('fails when a gate solution is empty', () => {
    const g = generate(1);
    g.gates[0]!.solution = '  ';
    expect(() => solve(g)).toThrow(UnsolvableCaseError);
  });

  it('rejects a gate that can never be reached', () => {
    const g = generate(1);
    g.gates[2]!.requiredFacts = ['never'];
    expect(() => solve(g)).toThrow(UnsolvableCaseError);
  });

  it('fails when a fragment is behind no gate, instead of reading it while locked', () => {
    const g = generate(0);
    const gate = g.gates.find((x) => x.unlocksFragment === 'F3')!;
    g.gates = g.gates.filter((x) => x !== gate);
    expect(() => solve(g)).toThrow(UnsolvableCaseError);
  });
});

describe('nudge ladder (rule 8)', () => {
  it('every seed 0..99 opens all fragments from text no contract matches, in 5 turns (1 + 1 + 3)', () => {
    for (let s = 0; s < 100; s++) expect(solveWithLadder(generate(s)).turns).toBeLessThanOrEqual(5);
  });
});
