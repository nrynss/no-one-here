import { describe, expect, it } from 'vitest';
import { addDone, CLOSED_KEY, DONE_KEY, migrateClosedToDone, nextCaseUnlocked, readClosed, readDone, type KeyStore } from './storage.js';
import { deserialise, serialise } from './index.js';
import type { SaveState } from '../case/types.js';

const mem = (init: Record<string, string> = {}): KeyStore & { m: Map<string, string> } => {
  const m = new Map(Object.entries(init));
  return { m, getItem: (k) => m.get(k) ?? null, setItem: (k, v) => void m.set(k, v), removeItem: (k) => void m.delete(k) };
};

describe('readClosed', () => {
  it('accepts the old shape and the new shape', () => {
    expect(readClosed(mem({ [CLOSED_KEY]: '{"seed":0}' }))).toEqual({ seed: 0 });
    expect(readClosed(mem({ [CLOSED_KEY]: '{"seed":0,"caseId":"night-desk"}' }))).toEqual({ seed: 0, caseId: 'night-desk' });
  });
  it('treats an unknown caseId, a bad seed and bad JSON as no marker', () => {
    expect(readClosed(mem({ [CLOSED_KEY]: '{"seed":0,"caseId":"nope"}' }))).toBeNull();
    expect(readClosed(mem({ [CLOSED_KEY]: '{"seed":"0"}' }))).toBeNull();
    expect(readClosed(mem({ [CLOSED_KEY]: '{' }))).toBeNull();
    expect(readClosed(mem())).toBeNull();
  });
});

describe('thehum:done', () => {
  it('adds each case once and ignores junk', () => {
    const s = mem();
    addDone(s, 'wakefield');
    addDone(s, 'wakefield');
    addDone(s, 'night-desk');
    expect(readDone(s)).toEqual(['wakefield', 'night-desk']);
    expect(readDone(mem({ [DONE_KEY]: '{"a":1}' }))).toEqual([]);
  });
  it('migrates a closed Wakefield marker (old shape) to done and removes the marker', () => {
    const s = mem({ [CLOSED_KEY]: '{"seed":0}' });
    migrateClosedToDone(s);
    expect(readDone(s)).toEqual(['wakefield']);
    expect(s.m.has(CLOSED_KEY)).toBe(false);
  });
  it('leaves a night-desk marker alone', () => {
    const s = mem({ [CLOSED_KEY]: '{"seed":0,"caseId":"night-desk"}' });
    migrateClosedToDone(s);
    expect(readDone(s)).toEqual([]);
    expect(s.m.has(CLOSED_KEY)).toBe(true);
  });
  it('unlocks NEXT CASE from done, or from an old closed marker with seed 0', () => {
    expect(nextCaseUnlocked(mem())).toBe(false);
    expect(nextCaseUnlocked(mem({ [DONE_KEY]: '["wakefield"]' }))).toBe(true);
    expect(nextCaseUnlocked(mem({ [CLOSED_KEY]: '{"seed":0}' }))).toBe(true); // seed 0 counts as done
    expect(nextCaseUnlocked(mem({ [CLOSED_KEY]: '{"seed":5}' }))).toBe(false);
    expect(nextCaseUnlocked(mem({ [CLOSED_KEY]: '{"seed":0,"caseId":"night-desk"}' }))).toBe(false);
  });
});

describe('SaveState caseId', () => {
  const base: SaveState = { seed: 0, unlockedFragments: [], shownFacts: [], contactStates: {}, currentBeat: 1, endingReached: null, createdAt: 'a', updatedAt: 'b' };
  it('round-trips caseId, and absent stays absent', () => {
    expect(deserialise(serialise({ ...base, caseId: 'night-desk' })).caseId).toBe('night-desk');
    expect('caseId' in deserialise(serialise(base))).toBe(false);
  });
});
