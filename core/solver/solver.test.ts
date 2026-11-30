import { describe, it, expect } from 'vitest';
import { generate } from '../case/generator.js';
import { solve, UnsolvableCaseError } from './index.js';
import { playTyped, solveWithLadder, turnLimit } from './ladder.js';
import { ACCEPT_FLOOR_AT, NUDGE_FRAGMENT_AT } from '../contracts/index.js';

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

describe('rule 8: the full state machine reaches nine digits', () => {
  it('seeds 0-99: junk-only and location-only input open every group within the derived limit', () => {
    for (let s = 0; s < 100; s++) {
      const g = generate(s);
      const { turns } = solveWithLadder(g);
      expect(turns).toBeLessThanOrEqual(turnLimit(g));
    }
  });

  it('the limit comes from the constants: gates x (ladder + floor)', () => {
    expect(turnLimit(generate(0))).toBe(3 * (NUDGE_FRAGMENT_AT + ACCEPT_FLOOR_AT));
  });

  it('seeds 0-99: typed solutions in four spoken forms fill the dialer with the relay code', () => {
    for (let s = 0; s < 100; s++) {
      const g = generate(s);
      expect(playTyped(g)).toBeLessThanOrEqual(turnLimit(g));
    }
  });

  it('a duplicate-group seed still solves (acceptance is per lead)', () => {
    const g = generate(0);
    g.fragments[1]!.value = g.fragments[1]!.value.replaceAll('971', '314');
    g.relayCode = '086-314-314';
    expect(playTyped(g)).toBeGreaterThan(0);
    expect(solveWithLadder(g).turns).toBeLessThanOrEqual(turnLimit(g));
  });
});
