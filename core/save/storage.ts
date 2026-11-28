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
