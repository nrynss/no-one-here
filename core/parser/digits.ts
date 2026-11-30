// Reads a spoken or typed relay group out of PLAYER text: "314", "3 1 4", "three one four",
// "three-one-four", "three fourteen", "oh eight six", "eighty six". Pure, no state.
// A group counts only as a standalone run: "3141592" and "13 4" are not 314.

// Null-prototype tables: player text such as "constructor" or "__proto__" must not match an inherited key.
const table = (o: Record<string, string>): Record<string, string> => Object.assign(Object.create(null) as Record<string, string>, o);
const UNITS = table({ zero: '0', oh: '0', o: '0', one: '1', two: '2', three: '3', four: '4', five: '5', six: '6', seven: '7', eight: '8', nine: '9' });
const TEENS = table({ ten: '10', eleven: '11', twelve: '12', thirteen: '13', fourteen: '14', fifteen: '15', sixteen: '16', seventeen: '17', eighteen: '18', nineteen: '19' });
const TENS = table({ twenty: '2', thirty: '3', forty: '4', fifty: '5', sixty: '6', seventy: '7', eighty: '8', ninety: '9' });

/** Words that stand for digits. The echo strips these as well as numerals. */
export const NUMBER_WORDS: ReadonlySet<string> = new Set([...Object.keys(UNITS), ...Object.keys(TEENS), ...Object.keys(TENS)]);

type Tok = { kind: 'num'; digits: string; numeral: boolean } | { kind: 'other' };

function tokenise(text: string): Tok[] {
  const words = text
    .toLowerCase()
    .replace(/[-_.,;:!?()[\]{}"'`/\\|]+/g, ' ')
    .split(/\s+/)
    .filter(Boolean);
  const out: Tok[] = [];
  for (let i = 0; i < words.length; i++) {
    const w = words[i]!;
    if (/^\d+$/.test(w)) out.push({ kind: 'num', digits: w, numeral: true });
    else if (w in TENS) {
      const next = words[i + 1];
      const unit = next !== undefined && next in UNITS && next !== 'zero' && next !== 'oh' && next !== 'o' ? UNITS[next]! : null;
      if (unit !== null) {
        out.push({ kind: 'num', digits: TENS[w]! + unit, numeral: false });
        i++;
      } else out.push({ kind: 'num', digits: TENS[w]! + '0', numeral: false });
    } else if (w in TEENS) out.push({ kind: 'num', digits: TEENS[w]!, numeral: false });
    else if (w in UNITS) out.push({ kind: 'num', digits: UNITS[w]!, numeral: false });
    else out.push({ kind: 'other' });
  }
  return out;
}

/**
 * Every standalone digit string the text could be saying. A run of consecutive number tokens gives
 * its concatenation; numeral tokens inside a run also count one by one ("314 971" gives both).
 * A leading-zero group is also offered without its zeros ("eighty six" for 086).
 */
export function digitsOf(text: string): string[] {
  const found = new Set<string>();
  let run: Extract<Tok, { kind: 'num' }>[] = [];
  const flush = (): void => {
    if (run.length > 0) {
      found.add(run.map((t) => t.digits).join(''));
      if (run.length > 1) for (const t of run) if (t.numeral) found.add(t.digits);
    }
    run = [];
  };
  for (const t of tokenise(text)) {
    if (t.kind === 'num') run.push(t);
    else flush();
  }
  flush();
  return [...found];
}

/** True when the text reports exactly this group (see digitsOf). */
export function reportsGroup(text: string, group: string): boolean {
  const bare = group.replace(/^0+/, '');
  return digitsOf(text).some((d) => d === group || (bare !== group && bare !== '' && d === bare));
}

/** The text without numerals or number words, for lines that reach the model (the echo). */
export function stripDigits(text: string): string {
  return text
    .replace(/-/g, ' ')
    .split(/(\s+)/)
    .filter((part) => {
      const w = part.toLowerCase().replace(/[^a-z0-9]/g, '');
      return !(/\d/.test(w) || NUMBER_WORDS.has(w));
    })
    .join('')
    .replace(/\s+/g, ' ')
    .trim();
}
