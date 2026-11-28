import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { generate } from '../../generator.js';
import { SHIPPED_VOICES, buildVoiceRegistry } from '../../../../cast/voices.js';
import { filterToken } from '../../../filter/index.js';
import { DENYLIST } from '../../../../shell/app/denylist.js';

const here = dirname(fileURLToPath(import.meta.url));
const read = (p: string) => readFileSync(join(here, p), 'utf8');
const HANDLES = ['torch042', 'spectre', 'm0xie', 'the-voice'];
const cards = Object.fromEntries(HANDLES.map((h) => [h, read(`cards/${h}.md`).trim()]));
const LFM = join(here, '../../../../.cache/weights/models/lfm');

// Words a card must not contain (character-cards.md: the 350M model copies them).
const CARD_BANNED = /\b(ai|assistant|chatbot|bot|model|program|help|helping|assist|support|actor|simulation|simulated|playing)\b/i;
const SERVICE = /how can i|sure!|great question|anything else/i;
const RELAY = /086|971|314/;
const REAL_WORLD = /@|https?:|www\.|\.com\b|\d{3}[\s-]?\d{3}/i;
const GORE = /\b(blood|bleed|bleeding|gore|corpse|knife|stab|scream|viscera|kill|killed|murder)\w*/i;

describe('cards', () => {
  it('there are exactly the four contacts', () => {
    expect(readdirSync(join(here, 'cards')).sort()).toEqual(HANDLES.map((h) => `${h}.md`).sort());
  });
  for (const h of HANDLES) {
    const c = cards[h]!;
    const lines = c.split('\n');
    it(`${h}: house format`, () => {
      expect(lines[0]).toMatch(/^You are .+, a real person (in a 2002 chat room|on a 2002 phone line)\.$/);
      expect(lines[1]).toMatch(/^handle: .+ year active: .+/);
      const speech = lines.find((l) => l.startsWith('speech: '))!;
      expect(speech.match(/"[^"]+"/g)).toHaveLength(2);
      expect(speech.split(' / ')).toHaveLength(2);
      const never = lines.find((l) => l.startsWith('never says: '))!;
      expect(never.match(/"[^"]+"/g)).toHaveLength(2);
      expect(lines[lines.length - 1]).toMatch(/^style: lowercase/);
      const order = ['handle:', 'speech:', 'never says:', 'style:'].map((k) => lines.findIndex((l) => l.startsWith(k)));
      expect([...order].sort((a, b) => a - b)).toEqual(order);
    });
    it(`${h}: no assistant words, no service phrases, no markdown, no emoji`, () => {
      expect(c).not.toMatch(CARD_BANNED);
      expect(c).not.toMatch(SERVICE);
      expect(c).not.toMatch(/[*#`]|[\u{1F300}-\u{1FAFF}]/u);
    });
    it(`${h}: no relay digits, contact details or gore`, () => {
      expect(c).not.toMatch(RELAY);
      expect(c.replace(/torch042|m0xie|2002/g, '')).not.toMatch(/\d/);
      expect(c).not.toMatch(REAL_WORLD);
      expect(c).not.toMatch(GORE);
    });
    it(`${h}: survives the contact-string filter unchanged`, () => {
      expect(filterToken(c, DENYLIST)).toBe(c);
    });
    it(`${h}: at most 480 characters (proxy when the tokenizer is not cached)`, () => {
      expect(c.length).toBeLessThanOrEqual(480);
    });
  }
  it.skipIf(!existsSync(join(LFM, 'tokenizer.json')))('every card is at most 120 LFM tokens', async () => {
    const { PreTrainedTokenizer } = await import('@huggingface/transformers');
    const j = (f: string) => JSON.parse(readFileSync(join(LFM, f), 'utf8'));
    const tok = new PreTrainedTokenizer(j('tokenizer.json'), j('tokenizer_config.json'));
    for (const h of HANDLES) expect(tok.encode(cards[h]!).length, h).toBeLessThanOrEqual(120);
  });
  it('the never-says lines are not also spoken', () => {
    for (const h of HANDLES) {
      const c = cards[h]!;
      const never = (c.match(/never says: (.*)/)![1]!.match(/"[^"]+"/g) ?? []);
      const rest = c.replace(/never says: .*/, '');
      for (const n of never) expect(rest).not.toContain(n);
    }
  });
});

describe('voices.json', () => {
  const voices = JSON.parse(read('voices.json')) as Record<string, { role: string; voiceId: string }>;
  it('matches the candidates in the bible', () => {
    expect(Object.fromEntries(Object.entries(voices).map(([k, v]) => [k, v.voiceId]))).toEqual({
      torch042: 'bm_george', spectre: 'am_onyx', m0xie: 'af_nova', 'the-voice': 'af_sky',
    });
  });
  it('every voice ships in cast/voices.ts and has a voice file in the manifest', () => {
    const manifest = JSON.parse(readFileSync(join(here, '../../../../public/manifest.json'), 'utf8')) as { models: { path: string }[] };
    const paths = manifest.models.map((f) => f.path);
    for (const v of Object.values(voices)) {
      expect(SHIPPED_VOICES as readonly string[]).toContain(v.voiceId);
      expect(paths).toContain(`models/kokoro/voices/${v.voiceId}.bin`);
    }
  });
  it('no voice is shared and the registry accepts them', () => {
    const ids = Object.values(voices).map((v) => v.voiceId);
    expect(new Set(ids).size).toBe(ids.length);
    expect(buildVoiceRegistry(Object.values(voices).map((v) => ({ id: v.role, voiceId: v.voiceId }))).size).toBe(4);
  });
  it('agrees with the generator contacts for seed 0 (role to voice)', () => {
    for (const c of generate(0).contacts) expect(Object.values(voices).find((v) => v.role === c.id)?.voiceId).toBe(c.voiceId);
  });
});

describe('endings', () => {
  const files = readdirSync(join(here, 'endings')).sort();
  it('has Escape and Long Night text and none for Unfinished', () => {
    expect(files).toEqual(['escape.txt', 'long-night.txt']);
  });
  for (const f of files) {
    const t = read(`endings/${f}`);
    it(`${f}: fictional, no relay code, no contact details, no gore`, () => {
      expect(t.trim().length).toBeGreaterThan(20);
      expect(t).not.toMatch(RELAY);
      expect(t).not.toMatch(/\d/);
      expect(t).not.toMatch(REAL_WORLD);
      expect(t).not.toMatch(GORE);
      expect(t).not.toMatch(CARD_BANNED);
      expect(filterToken(t, DENYLIST)).toBe(t);
    });
  }
  it('Escape ends on one held line', () => {
    const lines = read('endings/escape.txt').trimEnd().split('\n');
    expect(lines[lines.length - 2]).toBe('');
    expect(lines[lines.length - 1]).toMatch(/line/);
  });
  it('Long Night is a short contact message that knows the player', () => {
    const t = read('endings/long-night.txt').trim();
    expect(t.split('\n').length).toBeLessThanOrEqual(3);
    expect(t).toMatch(/same night/);
  });
  it('no ending id in the generated graph points at a missing text file', () => {
    for (const e of generate(0).endings) if (e.textPath) expect(existsSync(join(here, '../../../..', e.textPath))).toBe(true);
  });
});
