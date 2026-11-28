export interface PRNG {
  /** float in [0, 1) */
  next(): number;
  /** integer in [0, max) */
  nextInt(max: number): number;
}

const MASK = 0xffffffffffffffffn;

export function seed(n: number): PRNG {
  // Scramble so seed 0 gives a non-zero state (xorshift64 is stuck at 0).
  let state = ((BigInt(Math.trunc(n)) + 1n) * 0x9e3779b97f4a7c15n) & MASK;
  if (state === 0n) state = 0x9e3779b97f4a7c15n;

  const step = (): bigint => {
    state ^= (state << 13n) & MASK;
    state ^= state >> 7n;
    state ^= (state << 17n) & MASK;
    return state;
  };

  const next = (): number => Number(step() >> 11n) / 2 ** 53; // 53 bits: never reaches 1

  return {
    next,
    nextInt(max: number): number {
      return Math.floor(next() * max);
    },
  };
}
