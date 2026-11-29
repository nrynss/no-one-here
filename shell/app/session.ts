// Starting, resuming and ending a session: the save state's lifecycle (tasks 11.8, 11.9).
import type { CaseGraph, SaveState } from '../../core/case/types.js';
import { generate } from '../../core/case/generator.js';
import { loadGuest, saveGuest } from '../../core/save/storage.js';

export const CLOSED_KEY = 'thehum:closed';
export const SAVE_KEY = 'thehum:save';

export type Store = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

/** A fresh save for a case. The ally and watcher are online; the gone and the voice are not. */
export function newSave(graph: CaseGraph, now = new Date()): SaveState {
  const iso = now.toISOString();
  const contactStates: SaveState['contactStates'] = {};
  graph.contacts.forEach((c, i) => {
    contactStates[c.id] = { online: i < 2, lastSeen: i < 2 ? null : '2002-03-14T21:02:00.000Z', disappeared: false };
  });
  return { seed: graph.seed, unlockedFragments: [], shownFacts: [], contactStates, currentBeat: 1, endingReached: null, createdAt: iso, updatedAt: iso };
}

/** What a guest returns to: the stored save, a Long Night session after "close the case", or a new case. */
export type Start =
  | { kind: 'new'; graph: CaseGraph; state: SaveState }
  | { kind: 'resume'; graph: CaseGraph; state: SaveState }
  | { kind: 'long-night'; graph: CaseGraph; state: SaveState };

export function chooseStart(seed: number, store: Store = localStorage, now = new Date()): Start {
  const saved = loadGuest();
  if (saved) return { kind: 'resume', graph: generate(saved.seed), state: saved };
  const closed = readClosed(store);
  if (closed) {
    // Same case, same night: it already knows the player.
    const graph = generate(closed.seed);
    const state = newSave(graph, now);
    state.unlockedFragments = graph.fragments.map((f) => f.id);
    state.currentBeat = 9;
    state.endingReached = 'long-night';
    const ally = graph.contacts[0]!;
    state.contactStates[ally.id] = { online: false, lastSeen: now.toISOString(), disappeared: true };
    return { kind: 'long-night', graph, state };
  }
  const graph = generate(seed);
  return { kind: 'new', graph, state: newSave(graph, now) };
}

export function readClosed(store: Store): { seed: number } | null {
  try {
    const raw = store.getItem(CLOSED_KEY);
    if (!raw) return null;
    const v = JSON.parse(raw) as { seed?: unknown };
    return typeof v.seed === 'number' ? { seed: v.seed } : null;
  } catch {
    return null;
  }
}

/** Saves a guest game. Quota or private-mode errors must not stop play; false means it was not saved. */
export function persist(state: SaveState, now = new Date()): boolean {
  state.updatedAt = now.toISOString();
  try {
    saveGuest(state);
    return true;
  } catch {
    // shortcut: a full or blocked store loses this save; the next unlock tries again
    return false;
  }
}

/**
 * "close the case": the save is deleted, and only the seed is kept so a reopen can be the same night.
 * Account players also have the cloud copy deleted (DELETE /save). Guests make no request.
 */
export async function closeCase(seed: number, opts: { store?: Store; account?: boolean; fetchFn?: typeof fetch } = {}): Promise<void> {
  const store = opts.store ?? localStorage;
  // Each step is tried on its own: a storage failure must not skip the others or trap the ending.
  // The marker is written first, so a failed delete still reopens as Long Night.
  try {
    store.setItem(CLOSED_KEY, JSON.stringify({ seed }));
  } catch {
    // shortcut: with no marker, a reopen starts a new case; the save is still deleted below
  }
  try {
    store.removeItem(SAVE_KEY);
  } catch {
    // blocked storage: nothing more can be done locally
  }
  if (opts.account) {
    try {
      await (opts.fetchFn ?? fetch)('/save', { method: 'DELETE', credentials: 'same-origin' });
    } catch {
      // offline: the local copy is already gone
    }
  }
}

/**
 * The case for a new live session. Seed 0 (WAKEFIELD) unless `?seed=N` says otherwise: only seed 0 has
 * authored cards, a fax image and archive pages. A saved game still resumes whatever seed it was (see chooseStart).
 */
export function startSeed(search: string): number {
  const q = new URLSearchParams(search).get('seed');
  return q !== null && /^\d{1,9}$/.test(q) ? Number(q) : 0;
}
