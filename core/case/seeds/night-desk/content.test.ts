import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { SHIPPED_VOICES, buildVoiceRegistry } from '../../../../cast/voices.js';
import { filterToken } from '../../../filter/index.js';
import { DENYLIST } from '../../../../shell/app/denylist.js';
import { REGISTER_BANNED } from '../../../../scripts/eval-gate.js';

// File-level checks only. Nothing here calls generate(): the graph arrives in a later slice.
const here = dirname(fileURLToPath(import.meta.url));
const read = (p: string) => readFileSync(join(here, p), 'utf8');
const json = <T>(p: string) => JSON.parse(read(p)) as T;
const HANDLES = ['wren19', 'tally', 'lowtide', 'the-voice'];
const ROLES = ['ally', 'watcher', 'gone', 'voice'];
const cards = Object.fromEntries(HANDLES.map((h) => [h, read(`cards/${h}.md`).trim()]));
const LFM = join(here, '../../../../.cache/weights/models/lfm');

const CARD_BANNED = /\b(ai|assistant|chatbot|bot|model|program|help|helping|assist|support|actor|simulation|simulated|playing)\b/i;
const SERVICE = /how can i|sure!|great question|anything else/i;
const RELAY = /620|158|403|977/;
const REAL_WORLD = /@|https?:|www\.|\.com\b|\d{3}[\s-]?\d{3}/i;
const GORE = /\b(blood|bleed|bleeding|gore|corpse|knife|stab|scream|viscera|kill|killed|murder)\w*/i;
const DIGIT_WORD = '(?:zero|oh|one|two|three|four|five|six|seven|eight|nine)';
// Three digit words in a row (spaces, ellipses or hyphens between). A full stop breaks the run.
const DIGIT_RUN = new RegExp(`\\b${DIGIT_WORD}(?:[\\s-]+|\\.{3}\\s*)${DIGIT_WORD}(?:[\\s-]+|\\.{3}\\s*)${DIGIT_WORD}\\b`, 'i');

type Lines = { id: string; role: string; text: string }[];
const roleOf = (r: string): string => r;

// Every fixed line in the spec's section 10 (113 clips), flattened to (id, role, text).
function allLines(): Lines {
  const n = json<any>('nudges.json');
  const out: Lines = [];
  const add = (id: string, role: string, text: string) => out.push({ id, role: roleOf(role), text });
  add('op.first', 'ally', n.opening.first.ally);
  add('op.identity', 'ally', n.beat1.identity);
  add('op.who', 'ally', n.opening.who.ally);
  add('op.name', 'watcher', n.opening.who.watcher);
  const iv = json<Record<string, { lines: string[] }>>('interrupts.json');
  for (const r of ROLES) iv[r]!.lines.forEach((t, i) => add(`int.${r}.${i + 1}`, r, t));
  for (const r of ['ally', 'watcher', 'gone']) {
    for (const g of ['G1', 'G2', 'G3', 'G4']) {
      const rung = (n.ladder[r][g] as { kind: string; text?: string }[]).find((x) => x.kind === 'line')!;
      add(`lad.${r}.${g}`, r, rung.text!);
    }
    for (const m of ['fax', 'voicemail', 'archive', 'mail']) {
      add(`med.${r}.${m}`, r, n.medium[r][m]);
      add(`pin.${r}.${m}`, r, n.partialIn[r][m]);
    }
    for (const k of ['dialer', 'ack', 'partial', 'floor', 'ask']) add(`${k}.${r}`, r, n[k][r]);
  }
  add('close', 'voice', n.close.voice);
  (n.reveal as string[]).forEach((t, i) => add(`rev.${i + 1}`, 'voice', t));
  add('readback', 'voice', n.readback);
  add('ln.1', 'voice', n.longNight);
  for (const r of ROLES) add(`fb.${r}`, r, n.fallback[r]);
  for (const [id, v] of Object.entries(json<Record<string, { role: string; text: string }>>('final-act.json'))) add(id, v.role, v.text);
  return out;
}

describe('cards', () => {
  it('there are exactly the four contacts', () => {
    expect(readdirSync(join(here, 'cards')).sort()).toEqual(HANDLES.map((h) => `${h}.md`).sort());
  });
  for (const h of HANDLES) {
    const c = cards[h]!;
    const lines = c.split('\n');
    it(`${h}: house format`, () => {
      expect(lines[0]).toMatch(/^You are .+, a real person (in a chat room|on a phone line)\.$/);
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
      expect(c.replace(/wren19|2001/g, '')).not.toMatch(/\d/);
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
      const never = c.match(/never says: (.*)/)![1]!.match(/"[^"]+"/g) ?? [];
      const rest = c.replace(/never says: .*/, '');
      for (const n of never) expect(rest).not.toContain(n);
    }
  });
  it('no card trips the register guard the eval gate applies to model output', () => {
    // Scaffolding words are banned in output, so they must not be quoted in speech examples.
    for (const h of HANDLES) {
      const speech = cards[h]!.split('\n').filter((l) => /^(speech|asked who you are): /.test(l)).join(' ');
      for (const re of REGISTER_BANNED) expect(speech, `${h} ${re}`).not.toMatch(re);
    }
  });
});

describe('seat-two guard', () => {
  it('REGISTER_BANNED catches seat two and the second chair', () => {
    for (const s of ['seat two', 'Seat 2 is warm', 'the second chair']) expect(REGISTER_BANNED.some((re) => re.test(s)), s).toBe(true);
  });
  it('Wakefield cards, lines and endings hit no pattern', () => {
    const w = join(here, '../wakefield');
    const texts = [...readdirSync(join(w, 'cards')).map((f) => readFileSync(join(w, 'cards', f), 'utf8')), ...readdirSync(join(w, 'endings')).map((f) => readFileSync(join(w, 'endings', f), 'utf8'))];
    for (const f of ['nudges.json', 'interrupts.json', 'hints.json']) texts.push(...(readFileSync(join(w, f), 'utf8').match(/"[^"]+"/g) ?? []));
    // Card scaffolding labels ("handle:", "style:") are meant to be banned in output, so the cards are checked line by line on their speech only.
    for (const t of texts) {
      const speech = t.includes('handle:') ? t.split('\n').filter((l) => /^(speech|asked who you are): /.test(l)).join(' ') : t;
      for (const re of REGISTER_BANNED) expect(speech, `${re}`).not.toMatch(re);
    }
  });
});

describe('voices.json', () => {
  const voices = json<Record<string, { role: string; voiceId: string }>>('voices.json');
  it('reuses the four shipped Wakefield voices by role', () => {
    expect(voices).toEqual({
      wren19: { role: 'ally', voiceId: 'bm_george' },
      tally: { role: 'watcher', voiceId: 'am_onyx' },
      lowtide: { role: 'gone', voiceId: 'af_nova' },
      'the-voice': { role: 'voice', voiceId: 'af_sky' },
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
});

describe('fixed lines', () => {
  const lines = allLines();
  it('there are exactly 113 and every id is unique', () => {
    expect(lines).toHaveLength(113);
    expect(new Set(lines.map((l) => l.id)).size).toBe(113);
  });
  it('every role is a known role', () => {
    for (const l of lines) expect(ROLES, l.id).toContain(l.role);
  });
  it('interrupts: ten lines and tier1 of four per role', () => {
    const iv = json<Record<string, { tier1: number; lines: string[] }>>('interrupts.json');
    expect(Object.keys(iv).sort()).toEqual([...ROLES].sort());
    for (const r of ROLES) {
      expect(iv[r]!.lines, r).toHaveLength(10);
      expect(iv[r]!.tier1, r).toBe(4);
    }
  });
  it('ladder: each rung is [absence, line, fragment] for G1 to G4', () => {
    const n = json<any>('nudges.json');
    for (const r of ['ally', 'watcher', 'gone']) {
      expect(Object.keys(n.ladder[r])).toEqual(['G1', 'G2', 'G3', 'G4']);
      for (const g of Object.keys(n.ladder[r])) expect((n.ladder[r][g] as { kind: string }[]).map((x) => x.kind)).toEqual(['absence', 'line', 'fragment']);
    }
  });
  it('hints: F1 to F4 each have a cue and two hints', () => {
    const h = json<Record<string, { cue: string; hints: string[] }>>('hints.json');
    expect(Object.keys(h)).toEqual(['F1', 'F2', 'F3', 'F4']);
    for (const v of Object.values(h)) {
      expect(v.cue.length).toBeGreaterThan(0);
      expect(v.hints).toHaveLength(2);
    }
  });
  it('lowercase, twelve words or fewer, no digits, no relay code, no markdown or emoji', () => {
    for (const l of lines) {
      expect(l.text, l.id).toBe(l.text.toLowerCase());
      expect(l.text.trim().split(/\s+/).length, l.id).toBeLessThanOrEqual(12);
      expect(l.text, l.id).not.toMatch(/\d/);
      expect(l.text, l.id).not.toMatch(/[*#`_]|[\u{1F300}-\u{1FAFF}]/u);
      expect(l.text, l.id).not.toMatch(GORE);
      expect(l.text, l.id).not.toMatch(REAL_WORLD);
    }
  });
  it('no line is empty and none carries a banned register phrase', () => {
    for (const l of lines) {
      expect(l.text.trim().length, l.id).toBeGreaterThan(0);
      for (const re of REGISTER_BANNED) expect(l.text, `${l.id} ${re}`).not.toMatch(re);
    }
  });
  it('no three digit words in a row, except the one plain readback', () => {
    for (const l of lines) {
      if (l.id === 'readback') continue;
      expect(l.text, l.id).not.toMatch(DIGIT_RUN);
    }
  });
  it('the readback is the four groups in words, in clock order', () => {
    const t = lines.find((l) => l.id === 'readback')!.text;
    expect(t).toBe('six two zero... one five eight... four zero three... nine seven seven.');
  });
  it('no line passes through the contact-string filter changed', () => {
    for (const l of lines) expect(filterToken(l.text, DENYLIST), l.id).toBe(l.text);
  });
  it('no line says the reveal early: only the voice, only in rev.*', () => {
    for (const l of lines) if (!l.id.startsWith('rev.')) expect(l.text, l.id).not.toMatch(/practis|next you|a seat\b|sitting in it/);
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
      expect(t).toBe(t.toLowerCase());
      expect(filterToken(t, DENYLIST)).toBe(t);
    });
  }
  it('Escape ends on one held line about seat two', () => {
    const lines = read('endings/escape.txt').trimEnd().split('\n');
    expect(lines[lines.length - 2]).toBe('');
    expect(lines[lines.length - 1]).toMatch(/seat/);
  });
  it('Long Night is a short contact message', () => {
    expect(read('endings/long-night.txt').trim().split('\n').length).toBeLessThanOrEqual(3);
  });
});
