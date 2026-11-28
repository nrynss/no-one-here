export const SLOT_COUNT = 9;

export type Digits = ReadonlyArray<string | null>;

export const isFull = (d: Digits): boolean =>
  d.length === SLOT_COUNT && d.every((x) => x !== null && /^[0-9]$/.test(x));

/** `086-971-314` from nine filled digits; `_` for empty slots. */
export function formatNumber(d: Digits): string {
  const c = Array.from({ length: SLOT_COUNT }, (_, i) => d[i] ?? '_');
  return `${c.slice(0, 3).join('')}-${c.slice(3, 6).join('')}-${c.slice(6).join('')}`;
}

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
