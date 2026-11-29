import { describe, expect, it } from 'vitest';
import data from '../../core/case/seeds/wakefield/nudges.json';
import { filterToken } from '../../core/filter/index.js';
import { DENYLIST } from './denylist.js';

// A nudge must not teach the parser (horror-tone rule 6, plan review 3.4).
const KEYWORDS = /\b(hi|hello|hey|here|site|website)\b/i;

function lines(): string[] {
  const out: string[] = [];
  const walk = (v: unknown): void => {
    if (typeof v === 'string') out.push(v);
    else if (Array.isArray(v)) v.forEach(walk);
    else if (v && typeof v === 'object') Object.entries(v).forEach(([k, x]) => (k === 'kind' ? undefined : walk(x)));
  };
  walk(data);
  return out.filter((t) => !['absence', 'line', 'fragment'].includes(t));
}

describe('scripted nudge text', () => {
  it('has lines to check', () => expect(lines().length).toBeGreaterThan(20));
  it('never names a parser keyword', () => {
    for (const l of lines()) expect(l, l).not.toMatch(KEYWORDS);
  });
  it('passes the filter unchanged', () => {
    for (const l of lines()) expect(filterToken(l, DENYLIST), l).toBe(l);
  });
});
