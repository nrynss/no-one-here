import { describe, it, expect } from 'vitest';
import { generate } from '../case/generator.js';
import { solve, UnsolvableCaseError } from './index.js';

describe('solver', () => {
  it('passes seeds 0-99', () => {
    for (let s = 0; s < 100; s++) expect(solve(generate(s)).passed).toBe(true);
  });

  it('has no soft-locks for seeds 0-9', () => {
    for (let s = 0; s < 10; s++) expect(solve(generate(s)).softLocks).toHaveLength(0);
  });

  it('rejects a gate that can never be reached', () => {
    const g = generate(1);
    g.gates[2]!.requiredFacts = ['never'];
    expect(() => solve(g)).toThrow(UnsolvableCaseError);
  });
});
