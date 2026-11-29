// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { filterToken } from '../../core/filter/index.js';
import { REGISTER_BANNED } from '../../scripts/eval-gate.js';
import interrupts from '../../core/case/seeds/wakefield/interrupts.json';
import nudges from '../../core/case/seeds/wakefield/nudges.json';
import { DENYLIST } from './denylist.js';
import { pick } from './interrupts.js';
import { closeLine, dialerHint, mediumLine, nudge } from './nudges.js';

const CARD_BAN = /\b(ai|assistant|chatbot|bot|model|program|help|helping|assist|support)\b/i;
const KEYWORD = /\b(hi|hello|hey|here|site|website)\b/i;

const interruptLines = Object.values(interrupts).flatMap((e) => e.lines);
const nudgeLines: string[] = [
  // Record lookups are typed possibly-undefined; flatMap over entries keeps strings only.
  ...Object.values(nudges.ladder).flatMap((g) => Object.values(g).flatMap((r) => r.flatMap((x) => ('text' in x ? [x.text] : [])))),
  ...Object.values(nudges.medium).flatMap((m) => Object.values(m) as string[]),
  ...(Object.values(nudges.dialer) as string[]),
  nudges.close.voice,
].filter((x): x is string => typeof x === 'string');

describe.each([['interrupts', interruptLines], ['nudges', nudgeLines]])('%s lines', (_n, lines) => {
  it.each(lines.map((l) => [l]))('%s', (l) => {
    expect(filterToken(l, DENYLIST)).toBe(l);
    for (const re of REGISTER_BANNED) expect(re.test(l)).toBe(false);
    expect(CARD_BAN.test(l)).toBe(false);
    expect(l).not.toMatch(/\d|http|@/i);
    expect(l.trim().split(/\s+/).length).toBeLessThanOrEqual(8);
    expect(l).toBe(l.toLowerCase());
  });
});

describe('nudge lines never name a parser keyword', () => {
  it.each(nudgeLines.map((l) => [l]))('%s', (l) => expect(KEYWORD.test(l)).toBe(false));
});

describe('interrupts.json shape', () => {
  it('has the four roles with 10 lines each and a tier1 count of 4', () => {
    expect(Object.keys(interrupts).sort()).toEqual(['ally', 'gone', 'voice', 'watcher']);
    for (const e of Object.values(interrupts)) {
      expect(e.lines).toHaveLength(10);
      expect(e.tier1).toBe(4);
    }
  });
  it('the watcher has no counting or listening line', () => {
    expect(interrupts.watcher.lines.join(' ')).not.toMatch(/counting|listening for/);
  });
});

describe('pick', () => {
  it('returns lines in order, then null (silence)', () => {
    expect(pick('ally', 1)).toBe('i am talking, mate.');
    expect(pick('ally', 10)).toBe(interrupts.ally.lines[9]);
    expect(pick('ally', 11)).toBeNull();
    expect(pick('ally', 0)).toBeNull();
  });
  it('counters are per role', () => {
    expect(pick('watcher', 1)).toBe('wait.');
    expect(pick('gone', 1)).toBe('hold on.');
    expect(pick('voice', 1)).toBe('shh.');
  });
  it.each(['ally', 'watcher', 'gone', 'voice'] as const)('tier1Only stays in lines 1-4 and still ends at the cap: %s', (role) => {
    for (let n = 1; n <= 10; n++) expect(interrupts[role].lines.slice(0, 4)).toContain(pick(role, n, true));
    expect(pick(role, 11, true)).toBeNull();
  });
  it('gone lines never claim presence', () => {
    for (const l of interrupts.gone.lines) expect(l).not.toMatch(/\b(online|here|still)\b/);
  });
  it('cut phrases never return', () => {
    const all = Object.values(interrupts).flatMap((e) => e.lines).join(' | ');
    for (const bad of ["i'm still here", 'still talking', 'forget that', "you didn't type that", 'they always talk over me', 'same thing happened before', "it's counting", 'listening for you', 'i was online'])
      expect(all).not.toContain(bad);
  });
});

describe('nudges', () => {
  it('ladder is absence, then a line, then the fragment', () => {
    expect(nudge('ally', 'G1', 1)).toEqual({ kind: 'absence' });
    expect(nudge('ally', 'G1', 2)?.kind).toBe('line');
    expect(nudge('ally', 'G1', 3)).toEqual({ kind: 'fragment' });
    expect(nudge('ally', 'G1', 9)).toEqual({ kind: 'fragment' });
    expect(nudge('ally', 'G1', 0)).toBeNull();
  });
  it('every role and gate has three rungs; every medium has a line', () => {
    for (const r of ['ally', 'watcher', 'gone'] as const) {
      for (const g of ['G1', 'G2', 'G3'] as const) expect(nudges.ladder[r][g]).toHaveLength(3);
      for (const m of ['mail', 'fax', 'archive', 'voicemail'] as const) expect(mediumLine(r, m)).toBeTruthy();
      expect(dialerHint(r)).toBeTruthy();
    }
    expect(closeLine()).toBe('you can leave. nobody has, yet.');
  });
});
