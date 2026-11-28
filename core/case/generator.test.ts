import { describe, it, expect } from 'vitest';
import fc from 'fast-check';
import { generate } from './generator.js';
import { seed } from './prng.js';

describe('generator', () => {
  it('is deterministic for seeds 0-99', () => {
    fc.assert(
      fc.property(fc.integer({ min: 0, max: 99 }), (s) => {
        expect(JSON.stringify(generate(s))).toBe(JSON.stringify(generate(s)));
      }),
    );
  });

  it('seed 0 is WAKEFIELD', () => {
    const g = generate(0);
    expect(g.relayCode).toBe('086-971-314');
    expect(g.fragments.map((f) => f.medium)).toEqual(['fax', 'chat', 'archive']);
    expect(g.contacts.map((c) => c.handle)).toEqual(['torch042', 'spectre', 'm0xie', 'the-voice']);
  });

  it('rejects non-integer seeds', () => {
    for (const bad of [NaN, Infinity, 1.5]) expect(() => generate(bad)).toThrow(RangeError);
  });

  it('prng stays in range', () => {
    const p = seed(0);
    for (let i = 0; i < 1000; i++) {
      const x = p.next();
      expect(x).toBeGreaterThanOrEqual(0);
      expect(x).toBeLessThan(1);
    }
  });
});

describe('generator reads the WAKEFIELD seed files', () => {
  it('contact voices come from voices.json and card paths point into the seeds directory', async () => {
    const { default: voices } = await import('./seeds/wakefield/voices.json', { with: { type: 'json' } });
    const byRole = Object.fromEntries(Object.values(voices as Record<string, { role: string; voiceId: string }>).map((v) => [v.role, v.voiceId]));
    for (const seed of [0, 5]) {
      for (const c of generate(seed).contacts) {
        expect(c.voiceId).toBe(byRole[c.id]);
        expect(c.cardPath).toBe(`core/case/seeds/wakefield/cards/${c.handle}.md`);
      }
    }
  });
});
