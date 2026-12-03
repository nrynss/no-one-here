import type { SaveState } from '../case/types.js';
import { serialise, deserialise } from './index.js';

const STORAGE_KEY = 'thehum:save';

/** Reads localStorage key 'thehum:save'. Returns null if missing or invalid. */
export function loadGuest(): SaveState | null {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw === null) return null;
    return deserialise(raw);
  } catch {
    return null;
  }
}

/** Writes the state to localStorage key 'thehum:save'. */
export function saveGuest(state: SaveState): void {
  localStorage.setItem(STORAGE_KEY, serialise(state));
}

/** Triggers a JSON file download in the browser. */
export function exportJson(state: SaveState): void {
  const blob = new Blob([serialise(state)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = 'no-one-here-save.json';
  anchor.click();
  URL.revokeObjectURL(url);
}

/** Reads and validates a File, returning a SaveState or throwing SaveStateError. */
export async function importJson(file: File): Promise<SaveState> {
  const text = await file.text();
  return deserialise(text);
}

// ---- Closed marker and finished cases (spec section 11) ----

export const CLOSED_KEY = 'thehum:closed';
export const DONE_KEY = 'thehum:done';

export type KeyStore = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

// shortcut: a hand-kept list of case ids; add the id here when a third case ships.
const KNOWN_CASES: readonly string[] = ['wakefield', 'night-desk'];

/**
 * The closed marker. The old shape `{seed}` and the new `{seed, caseId?}` both read. An unknown caseId,
 * a non-number seed or bad JSON means no marker. `caseId` is kept only when the stored value had one.
 */
export function readClosed(store: KeyStore): { seed: number; caseId?: string } | null {
  try {
    const raw = store.getItem(CLOSED_KEY);
    if (!raw) return null;
    const v = JSON.parse(raw) as { seed?: unknown; caseId?: unknown } | null;
    if (!v || typeof v.seed !== 'number') return null;
    if (v.caseId === undefined) return { seed: v.seed };
    return typeof v.caseId === 'string' && KNOWN_CASES.includes(v.caseId) ? { seed: v.seed, caseId: v.caseId } : null;
  } catch {
    return null;
  }
}

/** Finished case ids from `thehum:done`. Anything that is not an array of strings reads as empty. */
export function readDone(store: KeyStore): string[] {
  try {
    const v = JSON.parse(store.getItem(DONE_KEY) ?? '[]') as unknown;
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

/** Adds a case id to `thehum:done` once. A blocked store loses it silently; the closed marker still unlocks Wakefield. */
export function addDone(store: KeyStore, caseId: string): void {
  const done = readDone(store);
  if (done.includes(caseId)) return;
  try {
    store.setItem(DONE_KEY, JSON.stringify([...done, caseId]));
  } catch {
    // shortcut: a full store skips the record; upgrade if the owner wants it guaranteed
  }
}

/** A closed Wakefield marker (old or new shape) becomes done += wakefield, then the marker is removed. */
export function migrateClosedToDone(store: KeyStore): void {
  const closed = readClosed(store);
  if (!closed || (closed.caseId ?? 'wakefield') !== 'wakefield') return;
  addDone(store, 'wakefield');
  try {
    store.removeItem(CLOSED_KEY);
  } catch {
    // blocked storage: nothing more can be done locally
  }
}

/** The NEXT CASE button shows when Wakefield is done, or was closed before `thehum:done` existed (seed 0, no caseId). */
export function nextCaseUnlocked(store: KeyStore): boolean {
  if (readDone(store).includes('wakefield')) return true;
  const closed = readClosed(store);
  return closed !== null && closed.seed === 0 && closed.caseId === undefined;
}
