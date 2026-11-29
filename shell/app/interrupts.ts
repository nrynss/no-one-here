// Interruption lines: what a contact says when the player types over it. Data is
// core/case/seeds/wakefield/interrupts.json, keyed by role (same keys as voices.json).
import data from '../../core/case/seeds/wakefield/interrupts.json';

export type Role = 'ally' | 'watcher' | 'gone' | 'voice';
type Entry = { tier1: number; lines: string[] };
const table = data as Record<Role, Entry>;

/**
 * The line for the n-th interruption of this role (1-based, a per-role counter kept by the caller).
 * Returns null after the last line: silence is the cap.
 * tier1Only (echo and reveal beats): stay in the plain tier, so a beat holds one scare.
 */
export function pick(role: Role, n: number, tier1Only = false): string | null {
  const e = table[role];
  if (!e || !Number.isInteger(n) || n < 1 || n > e.lines.length) return null;
  const i = tier1Only ? (n - 1) % e.tier1 : n - 1;
  return e.lines[i];
}
