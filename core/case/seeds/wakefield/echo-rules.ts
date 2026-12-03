import { seed as makePrng } from '../../prng.js';

// Echo-beat rules for Case WAKEFIELD (bible Part 5, beat 5; task 14.7).
// The contact quotes the player's own line back with exactly one word wrong.
// "Wrong" means swapped for a word of the same class, so the line still parses
// ("check the fax" -> "check the ledger"). There is no generic fallback: when a line holds
// no word that has a same-class partner, there is no echo (null) and the caller keeps its line.

export type EchoClass = 'thing' | 'place' | 'time' | 'verb' | 'mood' | 'person' | 'owner' | 'adv';

// Words grouped by class. A swap never leaves its class.
const CLASSES: Record<EchoClass, string[]> = {
  thing: ['fax', 'ledger', 'site', 'voicemail', 'phone', 'line', 'page', 'message', 'number', 'code', 'door'],
  place: ['window', 'room', 'house', 'kitchen', 'hallway', 'basement', 'street', 'stairs'],
  time: ['tonight', 'yesterday', 'morning', 'midnight', 'today', 'later'],
  verb: ['opened', 'closed', 'left', 'heard', 'saw', 'found', 'missed', 'answered', 'read', 'called'],
  mood: ['open', 'quiet', 'alone', 'awake', 'late', 'dark'],
  // Small closed sets: every member fits the same grammatical slot as the others.
  person: ['she', 'he'],
  owner: ['my', 'your'],
  adv: ['always', 'never'],
};

// Fact-match weight: how close the word sits to what the case is about. The echo
// picks the heaviest word in the line. Fragment media score highest (the ledger,
// the fax, the site and the voicemail are the facts the parser listens for).
const WEIGHT: Record<EchoClass, number> = { thing: 3, place: 2, time: 2, verb: 1, mood: 1, person: 1, owner: 1, adv: 1 };
const HEAVY = new Set(['fax', 'ledger', 'site', 'voicemail', 'line']);

export interface EchoResult {
  text: string;
  /** Index of the word that changed. */
  index: number;
  from: string;
  to: string;
}

const WORD = /^([^A-Za-z0-9]*)([A-Za-z']+)([^A-Za-z0-9]*)$/;

export interface EchoRules {
  classes: Record<string, string[]>;
  /** Weight per class name; a class missing here weighs 1. */
  weight: Record<string, number>;
  /** Words that weigh one more: the facts the parser listens for. */
  heavy: ReadonlySet<string>;
}

/**
 * The echo engine for one case: the same rules, a different word list. A swap never leaves its class,
 * keeps punctuation and word count, and never touches a token that holds a digit. Wakefield's output
 * is pinned by echo-rules.test.ts against golden output taken before this was a factory.
 */
export function makeEcho(rules: EchoRules) {
  const { classes, weight, heavy } = rules;
  interface Entry { cls: string; weight: number }
  const lexicon = new Map<string, Entry>();
  for (const cls of Object.keys(classes)) {
    for (const w of classes[cls]!) lexicon.set(w, { cls, weight: (weight[cls] ?? 1) + (heavy.has(w) ? 1 : 0) });
  }

  function lexicalOf(token: string): { pre: string; core: string; post: string; entry: Entry } | null {
    const m = WORD.exec(token);
    if (!m) return null; // digits or mixed tokens are never touched, so a relay group never changes
    const core = m[2]!;
    const entry = lexicon.get(core.toLowerCase());
    return entry ? { pre: m[1]!, core, post: m[3]!, entry } : null;
  }

  /** True when the line holds a word that has an unused same-class partner. */
  function swappable(line: string): boolean {
    const tokens = line.split(/\s+/);
    const present = new Set(tokens.map((t) => t.toLowerCase().replace(/[^a-z']/g, '')));
    return tokens.some((t) => {
      const lex = lexicalOf(t);
      return lex !== null && classes[lex.entry.cls]!.some((w) => !present.has(w));
    });
  }

  /** The player's last line of two or more words that can be echoed; else the last echoable line of any length; else undefined. */
  function pickSubstantive(inputs: string[]): string | undefined {
    const lines = inputs.map((l) => l.trim()).filter((l) => l.length > 0 && swappable(l));
    const long = lines.filter((l) => l.split(/\s+/).length >= 2);
    return long[long.length - 1] ?? lines[lines.length - 1];
  }

  /**
   * Swap exactly one word of the player's last substantive line. The heaviest swappable word goes
   * (ties broken by the seed), replaced by another word of its class that is not already in the line.
   * Digit tokens are never touched. Returns null when no line can be echoed safely.
   */
  function echo(inputs: string[], seed: number): EchoResult | null {
    const line = pickSubstantive(inputs);
    if (!line) return null;
    const tokens = line.split(/\s+/);
    const present = new Set(tokens.map((t) => t.toLowerCase().replace(/[^a-z']/g, '')));
    const usable = tokens
      .map((t, i) => ({ i, lex: lexicalOf(t) }))
      .filter((x) => x.lex !== null && classes[x.lex.entry.cls]!.some((w) => !present.has(w)));
    const top = Math.max(...usable.map((x) => x.lex!.entry.weight));
    const heaviest = usable.filter((x) => x.lex!.entry.weight === top);
    const r = makePrng(seed * 31 + tokens.length);
    const pick = heaviest[r.nextInt(heaviest.length)]!;
    const { pre, core, post, entry } = pick.lex!;
    const options = classes[entry.cls]!.filter((w) => !present.has(w));
    const repl = options[r.nextInt(options.length)]!;
    const to = core[0] === core[0]!.toUpperCase() && core[0] !== core[0]!.toLowerCase() ? repl[0]!.toUpperCase() + repl.slice(1) : repl;
    const out = tokens.slice();
    out[pick.i] = pre + to + post;
    return { text: out.join(' '), index: pick.i, from: tokens[pick.i]!, to: out[pick.i]! };
  }

  /** A swap is sensible when it stays in the word's class, keeps punctuation and word count, and adds no digits. */
  function isSensibleSwap(before: string, after: string): boolean {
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

  return { echo, pickSubstantive, isSensibleSwap };
}

const wakefield = makeEcho({ classes: CLASSES, weight: WEIGHT, heavy: HEAVY });
export const wakefieldEcho = wakefield.echo;
export const pickSubstantive = wakefield.pickSubstantive;
export const isSensibleSwap = wakefield.isSensibleSwap;

export const ECHO_CLASSES = CLASSES;
