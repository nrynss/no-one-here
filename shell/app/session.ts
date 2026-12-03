// Starting, resuming and ending a session: the save state's lifecycle (tasks 11.8, 11.9) and case selection (spec section 11).
import type { CaseGraph, SaveState } from '../../core/case/types.js';
import { generate } from '../../core/case/generator.js';
import { addDone, CLOSED_KEY, loadGuest, migrateClosedToDone, readClosed, saveGuest } from '../../core/save/storage.js';

// The closed marker and its reader live in core/save/storage.ts: one reader for the shell and the landing screen.
export { CLOSED_KEY, readClosed };
export const SAVE_KEY = 'thehum:save';
export const NIGHT_DESK = 'night-desk';

export type Store = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

/** A fresh save for a case. The ally and watcher are online; the gone and the voice are not. */
export function newSave(graph: CaseGraph, now = new Date()): SaveState {
  const iso = now.toISOString();
  const contactStates: SaveState['contactStates'] = {};
  graph.contacts.forEach((c, i) => {
    contactStates[c.id] = { online: i < 2, lastSeen: i < 2 ? null : '2002-03-14T21:02:00.000Z', disappeared: false };
  });
  return { seed: graph.seed, ...(graph.caseId ? { caseId: graph.caseId } : {}), unlockedFragments: [], shownFacts: [], contactStates, currentBeat: 1, endingReached: null, createdAt: iso, updatedAt: iso };
}

/** What a guest returns to: the stored save, a Long Night session after "close the case", or a new case. */
export type Start =
  | { kind: 'new'; graph: CaseGraph; state: SaveState }
  | { kind: 'resume'; graph: CaseGraph; state: SaveState; /** Episode 2 was asked for but a Wakefield save is open: the landing shows one line. */ notice?: 'wakefield-open' }
  | { kind: 'long-night'; graph: CaseGraph; state: SaveState };

/**
 * Spec section 11: `chooseStart(seed, caseId, store)`. The old `chooseStart(seed, store)` still works (Wakefield).
 * 1. An open save wins and resumes in its own case. Asking for episode 2 over an open Wakefield save sets `notice`.
 * 2. Episode 2 with no save: a closed Wakefield marker is migrated into thehum:done and cleared first,
 *    so the desk starts instead of Wakefield's Long Night.
 * 3. A closed marker plays Long Night in the case it names (no caseId means Wakefield).
 * On any other load a closed Wakefield marker is also recorded in thehum:done (the marker stays), so NEXT CASE shows.
 */
export function chooseStart(seed: number, caseOrStore?: string | Store, storeOrNow?: Store | Date, nowArg?: Date): Start {
  const legacy = typeof caseOrStore !== 'string';
  const caseId = legacy ? 'wakefield' : caseOrStore;
  const store = (legacy ? caseOrStore : (storeOrNow as Store | undefined)) ?? localStorage;
  const now = (legacy ? (storeOrNow as Date | undefined) : nowArg) ?? new Date();
  const saved = loadGuest();
  if (saved) {
    const savedCase = saved.caseId ?? 'wakefield';
    const r: Start = { kind: 'resume', graph: generate(saved.seed, savedCase), state: saved };
    return caseId === NIGHT_DESK && savedCase !== NIGHT_DESK ? { ...r, notice: 'wakefield-open' } : r;
  }
  if (caseId === NIGHT_DESK) migrateClosedToDone(store);
  else {
    const c = readClosed(store);
    if (c && c.seed === 0 && (c.caseId ?? 'wakefield') === 'wakefield') addDone(store, 'wakefield');
  }
  const closed = readClosed(store);
  if (closed) {
    // Same case, same night: it already knows the player.
    const graph = generate(closed.seed, closed.caseId ?? 'wakefield');
    const state = newSave(graph, now);
    state.unlockedFragments = graph.fragments.map((f) => f.id);
    state.currentBeat = 9;
    state.endingReached = 'long-night';
    const ally = graph.contacts[0]!;
    state.contactStates[ally.id] = { online: false, lastSeen: now.toISOString(), disappeared: true };
    return { kind: 'long-night', graph, state };
  }
  const graph = caseId === NIGHT_DESK ? generate(0, NIGHT_DESK) : generate(seed);
  return { kind: 'new', graph, state: newSave(graph, now) };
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
 * "close the case": the save is deleted, and only the seed (and the case, for episode 2) is kept so a reopen can be the same night.
 * The case is also added to thehum:done. Account players also have the cloud copy deleted (DELETE /save). Guests make no request.
 */
export async function closeCase(seed: number, opts: { store?: Store; account?: boolean; fetchFn?: typeof fetch; caseId?: string } = {}): Promise<void> {
  const store = opts.store ?? localStorage;
  const caseId = opts.caseId ?? 'wakefield';
  // Each step is tried on its own: a storage failure must not skip the others or trap the ending.
  // The marker is written first, so a failed delete still reopens as Long Night.
  try {
    // Wakefield keeps the old shape; episode 2 names itself.
    store.setItem(CLOSED_KEY, JSON.stringify(caseId === NIGHT_DESK ? { seed: 0, caseId } : { seed }));
  } catch {
    // shortcut: with no marker, a reopen starts a new case; the save is still deleted below
  }
  addDone(store, caseId);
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

/** `?case=night-desk` or `?case=2` is episode 2. Anything else, including `?case=1`, is Wakefield. `?seed=` is ignored for episode 2. */
export function startCase(search: string): 'wakefield' | 'night-desk' {
  const q = new URLSearchParams(search).get('case');
  return q === NIGHT_DESK || q === '2' ? NIGHT_DESK : 'wakefield';
}
