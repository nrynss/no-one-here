import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import { generate } from '../../core/case/generator.js';
import { deserialise } from '../../core/save/index.js';
import { allDigits, dialDigits, readback } from './script.js';
import { rewritePhones, filterToken } from '../../core/filter/index.js';
import { browserSeed, readSignals, SIGNAL_SEED_KEY } from './signals.js';
import { chooseStart, closeCase, CLOSED_KEY, newSave, persist, SAVE_KEY, startSeed } from './session.js';
import { CARDS, cardFor } from './cards.js';

describe('readback (the relay code reaches the player)', () => {
  const code = generate(0).relayCode; // 086-971-314
  it('says every digit, group by group, as words', () => {
    expect(readback(code)).toMatch(/^zero eight six\.\.\. nine seven one\.\.\. three one four\./);
  });
  it('holds no digit at all, so the 7+ digit phone rewrite cannot touch it', () => {
    const t = readback(code);
    expect(t).not.toMatch(/\d/);
    expect(filterToken(t, [])).toBe(t);
  });
  it('the premise holds: the filter does rewrite the code written as digits', () => {
    expect(rewritePhones(code)).not.toBe(code);
  });
});

describe('dialDigits', () => {
  const g = generate(0);
  it('puts each group in its slot of the relay code as its fragment unlocks', () => {
    expect(dialDigits(g, []).every((d) => d === null)).toBe(true);
    // WAKEFIELD is reverse order: F1 carries 314, the last group of 086-971-314
    expect(dialDigits(g, ['F1'])).toEqual([null, null, null, null, null, null, '3', '1', '4']);
    const all = dialDigits(g, ['F1', 'F2', 'F3']);
    expect(allDigits(all)).toBe(true);
    expect(all.join('')).toBe('086971314');
  });
});

describe('signals', () => {
  const mem = () => {
    const m = new Map<string, string>();
    return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), m };
  };
  it('uses real values when present', async () => {
    const real = await readSignals(
      { navigator: { hardwareConcurrency: 12, deviceMemory: 16, language: 'fr-FR', connection: { effectiveType: '4g' }, getBattery: async () => ({ level: 0.5 }) }, screen: { width: 2560, height: 1440 } },
      mem(),
    );
    expect(real).toMatchObject({ cores: 12, deviceMemory: 16, language: 'fr-FR', connection: '4g', battery: 0.5, screen: { w: 2560, h: 1440 } });
  });
  it('invents the same values all session: the seed is kept in one storage key', async () => {
    const store = mem();
    const a = await readSignals({}, store);
    const b = await readSignals({}, store);
    expect(a).toEqual(b);
    expect([...store.m.keys()]).toEqual([SIGNAL_SEED_KEY]);
    expect(a.cores).toBeGreaterThan(0);
    expect(a.screen.w).toBeGreaterThan(0);
  });
  it('does not use the case seed: the browser seed decides, so two browsers differ', async () => {
    const seeds = new Set<number>();
    for (let i = 0; i < 20; i++) seeds.add(browserSeed(mem(), () => i * 7919 + 3));
    expect(seeds.size).toBe(20);
    const invent = async (n: number) => readSignals({}, { getItem: () => String(n), setItem() {} });
    const all = await Promise.all([1, 2, 3, 4, 5, 6].map(invent));
    const distinct = new Set(all.map((s) => `${s.connection}${s.deviceMemory}${s.cores}${s.screen.w}${s.battery}`));
    expect(distinct.size).toBeGreaterThan(1);
  });
  it('the old case-seed argument is ignored, never used as the seed', async () => {
    localStorage.clear();
    const a = await readSignals({}, 7 as never);
    expect(localStorage.getItem(SIGNAL_SEED_KEY)).not.toBeNull();
    const b = await readSignals({}, 7 as never);
    expect(a).toEqual(b);
  });
  it('a blocked store still gives values', async () => {
    const blocked = { getItem: () => { throw new Error('blocked'); }, setItem: () => { throw new Error('blocked'); } };
    expect((await readSignals({}, blocked)).cores).toBeGreaterThan(0);
  });
  it('a battery API that throws does not break the read', async () => {
    const s = await readSignals({ navigator: { getBattery: async () => { throw new Error('x'); } } }, mem());
    expect(s.battery).toBeGreaterThan(0);
  });
  it('reads without any network call', async () => {
    const f = vi.fn();
    vi.stubGlobal('fetch', f);
    await readSignals({}, mem());
    expect(f).not.toHaveBeenCalled();
    vi.unstubAllGlobals();
  });
});

describe('save and endings', () => {
  const mem = () => {
    const m = new Map<string, string>();
    return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k), m };
  };
  it('persist writes a save that reads back', () => {
    localStorage.clear();
    const g = generate(0);
    const st = newSave(g);
    st.unlockedFragments.push('F1');
    persist(st);
    expect(deserialise(localStorage.getItem(SAVE_KEY)!).unlockedFragments).toEqual(['F1']);
    const s = chooseStart(0, localStorage);
    expect(s.kind).toBe('resume');
    expect(s.state.unlockedFragments).toEqual(['F1']);
  });
  it('close the case deletes the save, keeps only the seed, and makes no request for a guest', async () => {
    localStorage.clear();
    const f = vi.fn();
    persist(newSave(generate(0)));
    await closeCase(0, { fetchFn: f as never });
    expect(localStorage.getItem(SAVE_KEY)).toBeNull();
    expect(localStorage.getItem(CLOSED_KEY)).toBe('{"seed":0}');
    expect(f).not.toHaveBeenCalled();
  });
  it('a storage failure does not stop the close or the cloud delete', async () => {
    const bad = { getItem: () => null, setItem: () => { throw new Error('quota'); }, removeItem: () => { throw new Error('blocked'); } };
    const f = vi.fn(async () => new Response(null, { status: 204 }));
    await expect(closeCase(1, { store: bad, account: true, fetchFn: f as never })).resolves.toBeUndefined();
    expect(f).toHaveBeenCalled();
  });
  it('an account player also gets DELETE /save', async () => {
    const st = mem();
    const f = vi.fn(async () => new Response(null, { status: 204 }));
    await closeCase(4, { store: st, account: true, fetchFn: f as never });
    expect(f).toHaveBeenCalledWith('/save', expect.objectContaining({ method: 'DELETE' }));
  });
  it('reopening after close is the same night in a known state (Long Night)', () => {
    localStorage.clear();
    localStorage.setItem(CLOSED_KEY, '{"seed":0}');
    const s = chooseStart(99, localStorage);
    expect(s.kind).toBe('long-night');
    expect(s.graph.seed).toBe(0);
    expect(s.state.endingReached).toBe('long-night');
    expect(s.state.unlockedFragments).toEqual(['F1', 'F2', 'F3']);
  });
  it('a broken save falls back to a new case', () => {
    localStorage.clear();
    localStorage.setItem(SAVE_KEY, '{nope');
    expect(chooseStart(5, localStorage).kind).toBe('new');
  });
  it('a new live session starts at seed 0; ?seed=N still works; junk falls back to 0', () => {
    expect(startSeed('')).toBe(0);
    expect(startSeed('?seed=5')).toBe(5);
    expect(startSeed('?seed=abc')).toBe(0);
    expect(startSeed('?seed=1234567890')).toBe(0); // more than 9 digits
  });
  it('a saved random-seed game still resumes; nothing is cleared', () => {
    localStorage.clear();
    persist(newSave(generate(5)));
    const s = chooseStart(startSeed(''), localStorage);
    expect(s.kind).toBe('resume');
    expect(s.graph.seed).toBe(5);
    expect(localStorage.getItem(SAVE_KEY)).not.toBeNull();
  });
  it('with no save the default start is the WAKEFIELD case', () => {
    localStorage.clear();
    const s = chooseStart(startSeed(''), localStorage);
    expect(s.kind).toBe('new');
    expect(s.graph.seed).toBe(0);
  });
});

describe('cards', () => {
  it('uses the bundled card, else a one-line default', () => {
    expect(cardFor({ id: 'ally', handle: 'torch042' }, { torch042: 'CARD\n' })).toBe('CARD');
    expect(cardFor({ id: 'nobody', handle: 'a' }, {})).toContain('a');
  });
  it('the game bundle is the seeds directory: four cards, each the file on disk', () => {
    const dir = 'core/case/seeds/wakefield/cards';
    const names = readdirSync(dir).filter((f) => f.endsWith('.md')).map((f) => f.replace(/\.md$/, '')).sort();
    expect(Object.keys(CARDS).sort()).toEqual(names);
    expect(names).toHaveLength(4);
    for (const n of names) expect(CARDS[n]).toBe(readFileSync(`${dir}/${n}.md`, 'utf8'));
  });
  it('every contact of seed 0 gets its own authored card, never the default', () => {
    for (const c of generate(0).contacts) {
      expect(cardFor(c)).toBe(CARDS[c.handle]!.trim());
      expect(cardFor(c)).toContain(`You are ${c.handle === 'the-voice' ? 'the voice' : c.handle}`);
    }
  });
  it('a random seed gets the role card with its own handle swapped in', () => {
    const g = generate(7);
    const ally = g.contacts[0]!;
    expect(ally.handle).not.toBe('torch042');
    const card = cardFor(ally);
    expect(card).toContain(`You are ${ally.handle}`);
    expect(card).not.toContain('torch042');
  });
});
