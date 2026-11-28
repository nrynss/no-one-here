import { seed as makePrng } from '../case/prng.js';

// Words an echo can swap in. They read as the player's own line gone slightly wrong.
const SWAPS = ['again', 'alone', 'tonight', 'quiet', 'her', 'behind', 'nobody', 'twice', 'closer', 'still'];

/** One word of the player's line swapped for another, chosen from the seed. Same input and seed give the same line. */
export function mutateEcho(text: string, seed: number): string {
  const words = text.trim().split(/\s+/);
  const r = makePrng(seed * 31 + words.length);
  const long = words.map((w, i) => (/^[A-Za-z']{4,}$/.test(w) ? i : -1)).filter((i) => i >= 0);
  const pool = long.length > 0 ? long : words.map((_, i) => i);
  const at = pool[r.nextInt(pool.length)]!;
  const old = words[at]!.toLowerCase();
  const choices = SWAPS.filter((w) => w !== old);
  words[at] = choices[r.nextInt(choices.length)]!;
  return words.join(' ');
}
