// Scripted nudges. Pure lookups over core/case/seeds/<case>/nudges.json (Wakefield unless a caseId is given).
// Delivery of a fragment stays in core: a 'fragment' rung is only a marker.
import wakefield from '../../core/case/seeds/wakefield/nudges.json';
import nightDesk from '../../core/case/seeds/night-desk/nudges.json';

export type Role = 'ally' | 'watcher' | 'gone';
export type Gate = 'G1' | 'G2' | 'G3' | 'G4';
export type Medium = 'mail' | 'fax' | 'archive' | 'voicemail';
/** absence: show the typing cue, then nothing. line: say text. fragment: core hands over the real fragment. */
export type Rung = { kind: 'absence' } | { kind: 'line'; text: string } | { kind: 'fragment' };

interface Data {
  ladder: Record<Role, Record<Gate, Rung[]>>;
  medium: Record<Role, Record<Medium, string>>;
  partialIn: Record<Role, Record<Medium, string>>;
  beat1: { identity: string };
  ask: Record<Role, string>;
  dialer: Record<Role, string>;
  close: { voice: string };
}
const data: Record<string, Data> = { wakefield: wakefield as unknown as Data, 'night-desk': nightDesk as unknown as Data };
const d = (caseId: string): Data => data[caseId] ?? data.wakefield!;

/** Rung for the n-th unanswered turn at a gate (1-based). Past the last rung, the fragment stays handed over. */
export function nudge(role: Role, gate: Gate, n: number, caseId = 'wakefield'): Rung | null {
  const rungs = d(caseId).ladder[role]?.[gate];
  if (!rungs || !Number.isInteger(n) || n < 1) return null;
  return rungs[Math.min(n, rungs.length) - 1];
}

/** The line that names where a new fragment landed. */
export const mediumLine = (role: Role, m: Medium, caseId = 'wakefield'): string | null => d(caseId).medium[role]?.[m] ?? null;
/** Said when the last group arrives. */
export const dialerHint = (role: Role, caseId = 'wakefield'): string | null => d(caseId).dialer[role] ?? null;
/** The voice, before the close-the-case button. */
export const closeLine = (caseId = 'wakefield'): string => d(caseId).close.voice;
/** A plausible but incomplete try at the open lead: names where to look again, never what is there. */
export const partialIn = (role: Role, m: Medium, caseId = 'wakefield'): string | null => d(caseId).partialIn[role]?.[m] ?? null;
/** Beat 1: the reply to "who are you?". */
export const identityLine = (caseId = 'wakefield'): string => d(caseId).beat1.identity;
/** Beat 1: the player asks who the ally is. A plain test on the first line; anything else starts the exchange. */
export const isIdentityQuestion = (text: string): boolean => /\bwho\s+(are|is|am)\b|\bwho'?s\s+(this|there|that)\b|\byour\s+name\b|\bwhat\s+are\s+you\b/i.test(text);
/** Said after a new item lands: the player's job is to say what it gives. */
export const askLine = (role: Role, caseId = 'wakefield'): string | null => d(caseId).ask[role] ?? null;
