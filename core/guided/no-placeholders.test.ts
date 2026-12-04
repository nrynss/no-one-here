import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { generate } from '../case/generator.js';
import { nightDeskHint } from '../case/seeds/night-desk/case.js';
import { hintText } from './hints.js';

const BRACES = /[{}]/;
const graphs = [...Array.from({ length: 100 }, (_, i) => generate(i)), generate(0, 'night-desk')];

describe('no unfilled {placeholder} reaches the player', () => {
  it('every cue and both hint rungs, for every seed of both cases, hold no braces', () => {
    for (const g of graphs) {
      for (const f of g.fragments) {
        const texts = [f.cue ?? '', ...([1, 2] as const).map((r) => (g.caseId === 'night-desk' ? nightDeskHint(g, f.id, r) : hintText(g, f, r)))];
        for (const t of texts) {
          expect(t, `${g.caseId ?? 'wakefield'} seed ${g.seed} ${f.id}`).not.toMatch(BRACES);
          expect(t.length).toBeGreaterThan(0);
        }
      }
    }
  });

  it('the Night Desk cue names its ally', () => {
    expect(generate(0, 'night-desk').fragments[0]!.cue).toContain('wren19');
  });

  it('no authored seed data file (nudges, interrupts, final act, voices) holds a brace', () => {
    const root = 'core/case/seeds';
    for (const seed of readdirSync(root)) {
      for (const file of readdirSync(join(root, seed)).filter((n) => n.endsWith('.json') && n !== 'hints.json')) {
        const strings: string[] = [];
        JSON.stringify(JSON.parse(readFileSync(join(root, seed, file), 'utf8')), (_k, v: unknown) => (typeof v === 'string' ? (strings.push(v), v) : v));
        for (const t of strings) expect(t, `${seed}/${file}`).not.toMatch(BRACES);
      }
    }
  });
});
