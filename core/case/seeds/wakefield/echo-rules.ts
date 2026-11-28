import { seed as makePrng } from '../../prng.js';
import { mutateEcho } from '../../../contracts/echo.js';

// Echo-beat rules for Case WAKEFIELD (bible Part 5, beat 5; task 14.7).
// The contact quotes the player's own line back with exactly one word wrong.
// "Wrong" means swapped for a word of the same class, so the line still parses
// ("check the fax" -> "check the ledger"), never for a random word.

export type EchoClass = 'thing' | 'place' | 'time' | 'verb' | 'mood';

// Words grouped by class. A swap never leaves its class.
const CLASSES: Record<EchoClass, string[]> = {
  thing: ['fax', 'ledger', 'site', 'voicemail', 'phone', 'line', 'page', 'message', 'number', 'code', 'door'],
  place: ['window', 'room', 'house', 'kitchen', 'hallway', 'basement', 'street', 'stairs'],
  time: ['tonight', 'yesterday', 'morning', 'midnight', 'today', 'later'],
  verb: ['opened', 'closed', 'left', 'heard', 'saw', 'found', 'missed', 'answered', 'read', 'called'],
  mood: ['open', 'quiet', 'alone', 'awake', 'late', 'dark'],
};

// Fact-match weight: how close the word sits to what the case is about. The echo
// picks the heaviest word in the line. Fragment media score highest (the ledger,
// the fax, the site and the voicemail are the facts the parser listens for).
const WEIGHT: Record<EchoClass, number> = { thing: 3, place: 2, time: 2, verb: 1, mood: 1 };
const HEAVY = new Set(['fax', 'ledger', 'site', 'voicemail', 'line']);

interface Entry { cls: EchoClass; weight: number }
const LEXICON = new Map<string, Entry>();
for (const cls of Object.keys(CLASSES) as EchoClass[]) {
  for (const w of CLASSES[cls]) LEXICON.set(w, { cls, weight: WEIGHT[cls] + (HEAVY.has(w) ? 1 : 0) });
}

export interface EchoResult {
  text: string;
  /** Index of the word that changed, or -1 when the core fallback was used. */
  index: number;
  from: string;
  to: string;
}

const TOKEN = /^([^A-Za-z0-9]*)([A-Za-z']+)([^A-Za-z0-9]*)$/;

function lexicalOf(token: string): { pre: string; core: string; post: string; entry: Entry } | null {
  const m = TOKEN.exec(token);
  if (!m) return null; // digits or mixed tokens are never touched, so a relay group never changes
  const core = m[2]!;
  const entry = LEXICON.get(core.toLowerCase());
  return entry ? { pre: m[1]!, core, post: m[3]!, entry } : null;
}

/** The player's last line of two or more words that holds a known word; else the last line of two words; else the last line. */
export function pickSubstantive(inputs: string[]): string | undefined {
  const lines = inputs.map((l) => l.trim()).filter((l) => l.length > 0);
  const long = lines.filter((l) => l.split(/\s+/).length >= 2);
  const known = long.filter((l) => l.split(/\s+/).some((t) => lexicalOf(t)));
  return known[known.length - 1] ?? long[long.length - 1] ?? lines[lines.length - 1];
}

/**
 * Swap exactly one word of the player's last substantive line. The heaviest known word goes
 * (ties broken by the seed), replaced by another word of its class that is not already in the line.
 * When the line holds no known word, the core `mutateEcho` swap is used, so a line is always returned
 * and it always differs. Returns null only for empty input.
 */
export function wakefieldEcho(inputs: string[], seed: number): EchoResult | null {
  const line = pickSubstantive(inputs);
  if (!line) return null;
  const tokens = line.split(/\s+/);
  const found = tokens.map((t, i) => ({ i, lex: lexicalOf(t) })).filter((x) => x.lex !== null);
  const present = new Set(tokens.map((t) => t.toLowerCase().replace(/[^a-z']/g, '')));
  // A line that already holds every word of a class leaves no swap, so it falls back too.
  const free = (x: (typeof found)[number]) => CLASSES[x.lex!.entry.cls].some((w) => !present.has(w));
  if (found.filter(free).length === 0) {
    const text = mutateEcho(line, seed);
    const out = text.split(/\s+/);
    const index = out.findIndex((w, i) => w !== tokens[i]);
    return { text, index, from: tokens[index] ?? '', to: out[index] ?? '' };
  }
  const usable = found.filter(free);
  const top = Math.max(...usable.map((x) => x.lex!.entry.weight));
  const heaviest = usable.filter((x) => x.lex!.entry.weight === top);
  const r = makePrng(seed * 31 + tokens.length);
  const pick = heaviest[r.nextInt(heaviest.length)]!;
  const { pre, core, post, entry } = pick.lex!;
  const options = CLASSES[entry.cls].filter((w) => !present.has(w));
  const repl = options[r.nextInt(options.length)]!;
  const to = core[0] === core[0]!.toUpperCase() && core[0] !== core[0]!.toLowerCase() ? repl[0]!.toUpperCase() + repl.slice(1) : repl;
  const out = tokens.slice();
  out[pick.i] = pre + to + post;
  return { text: out.join(' '), index: pick.i, from: tokens[pick.i]!, to: out[pick.i]! };
}

/** A swap is sensible when it stays in the word's class, keeps punctuation and word count, and adds no digits. */
export function isSensibleSwap(before: string, after: string): boolean {
  const a = before.split(/\s+/);
  const b = after.split(/\s+/);
  if (a.length !== b.length) return false;
  const diff = a.map((w, i) => i).filter((i) => a[i] !== b[i]);
  if (diff.length !== 1) return false;
  const x = lexicalOf(a[diff[0]!]!);
  const y = lexicalOf(b[diff[0]!]!);
  if (!x || !y) return false;
  return x.entry.cls === y.entry.cls && x.pre === y.pre && x.post === y.post && !/\d/.test(b[diff[0]!]!);
}

export const ECHO_CLASSES = CLASSES;
