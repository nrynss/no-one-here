/** Wakefield's slot count. A case with more groups passes its own (core/guided/dial.ts slotCount). */
export const SLOT_COUNT = 9;

export type Digits = ReadonlyArray<string | null>;

export const isFull = (d: Digits, slots = SLOT_COUNT): boolean =>
  d.length === slots && d.every((x) => x !== null && /^[0-9]$/.test(x));

/** `086-971-314` from nine filled digits (`620-158-403-977` from twelve); `_` for empty slots. */
export function formatNumber(d: Digits, slots = SLOT_COUNT): string {
  const c = Array.from({ length: slots }, (_, i) => d[i] ?? '_');
  return Array.from({ length: slots / 3 }, (_, g) => c.slice(g * 3, g * 3 + 3).join('')).join('-');
}

/** Position-only labels: `1 OF 3`..`3 OF 3`, or `1 OF 4`..`4 OF 4`. */
export const groupLabelsFor = (slots = SLOT_COUNT): string[] =>
  Array.from({ length: slots / 3 }, (_, g) => `${g + 1} OF ${slots / 3}`);

const WORDS = ['zero', 'one', 'two', 'three', 'four', 'five', 'six'];
export const countWord = (n: number): string => WORDS[n] ?? String(n);

/** The connection log, typed one line at a time (shell-ux.md 7.3). */
export function connectionLog(number: string): string[] {
  return [
    'INITIATING RELAY SEQUENCE...',
    `DIALLING  [${number}]...`,
    '  ATZ',
    '  OK',
    `  ATDT[${number}]`,
    '  CONNECT 56000',
    'HANDSHAKING...',
    '  CARRIER DETECTED',
    '  NEGOTIATING PROTOCOL...',
    '  V.90 ESTABLISHED',
    'LINE OPEN.',
  ];
}

/** Stable in-fiction 8-char hex session id from the dialled number (FNV-1a, twice). */
export function sessionIdFor(number: string): string {
  let h = 0x811c9dc5;
  let g = 0x01000193;
  for (const ch of number) {
    h = Math.imul(h ^ ch.charCodeAt(0), 0x01000193) >>> 0;
    g = Math.imul(g ^ h, 0x85ebca6b) >>> 0;
  }
  return ((h ^ g) >>> 0).toString(16).padStart(8, '0').toUpperCase();
}

export function formatDuration(totalSeconds: number): string {
  const s = Math.max(0, Math.floor(totalSeconds));
  const p = (n: number) => String(n).padStart(2, '0');
  return `${p(Math.floor(s / 3600))}:${p(Math.floor((s % 3600) / 60))}:${p(s % 60)}`;
}
