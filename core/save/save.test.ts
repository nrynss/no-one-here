import { describe, it, expect } from 'vitest';
import * as fc from 'fast-check';
import { serialise, deserialise } from './index.js';
import type { SaveState } from '../case/types.js';

const contactStateArb = fc.record({
  online: fc.boolean(),
  lastSeen: fc.oneof(fc.string(), fc.constant(null)),
  disappeared: fc.boolean(),
});

// Exclude keys that JSON.parse strips or coerces (__proto__, constructor, etc.)
const safeKeyArb = fc.string({ minLength: 1 }).filter(
  (k) => k !== '__proto__' && k !== 'constructor' && k !== 'prototype',
);

const saveStateArb: fc.Arbitrary<SaveState> = fc.record({
  seed: fc.integer(),
  unlockedFragments: fc.array(fc.string()),
  shownFacts: fc.array(fc.string()),
  contactStates: fc.dictionary(safeKeyArb, contactStateArb),
  currentBeat: fc.integer(),
  endingReached: fc.oneof(
    fc.constant('escape' as const),
    fc.constant('long-night' as const),
    fc.constant('unfinished' as const),
    fc.constant(null),
  ),
  createdAt: fc.string(),
  updatedAt: fc.string(),
});

describe('SaveState round-trip', () => {
  it('deserialise(serialise(state)) deepEquals state for 1000 generated values', () => {
    fc.assert(
      fc.property(saveStateArb, (state) => {
        const result = deserialise(serialise(state));
        expect(result).toEqual(state);
      }),
      { numRuns: 1000 },
    );
  });
});
