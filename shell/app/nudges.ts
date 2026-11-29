// Scripted nudges. Pure lookups over core/case/seeds/wakefield/nudges.json. Delivery of a fragment
// stays in core: a 'fragment' rung is only a marker.
import data from '../../core/case/seeds/wakefield/nudges.json';

export type Role = 'ally' | 'watcher' | 'gone';
export type Gate = 'G1' | 'G2' | 'G3';
export type Medium = 'mail' | 'fax' | 'archive' | 'voicemail';
/** absence: show the typing cue, then nothing. line: say text. fragment: core hands over the real fragment. */
export type Rung = { kind: 'absence' } | { kind: 'line'; text: string } | { kind: 'fragment' };

const d = data as unknown as {
  ladder: Record<Role, Record<Gate, Rung[]>>;
  medium: Record<Role, Record<Medium, string>>;
  dialer: Record<Role, string>;
  close: { voice: string };
};

/** Rung for the n-th unanswered turn at a gate (1-based). Past the last rung, the fragment stays handed over. */
export function nudge(role: Role, gate: Gate, n: number): Rung | null {
  const rungs = d.ladder[role]?.[gate];
  if (!rungs || !Number.isInteger(n) || n < 1) return null;
  return rungs[Math.min(n, rungs.length) - 1];
}

/** The line that names where a new fragment landed. */
export const mediumLine = (role: Role, m: Medium): string | null => d.medium[role]?.[m] ?? null;
/** Said when the last group arrives. */
export const dialerHint = (role: Role): string | null => d.dialer[role] ?? null;
/** The voice, before the close-the-case button. */
export const closeLine = (): string => d.close.voice;
