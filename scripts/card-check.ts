// Card checks shared by the eval gate and the tests: the real LFM token count, and two checks on model output.
// The 350M model copies words from its card, so the gate looks for output made only of the card's own
// scaffolding words (handle line, role, style line), built from the card text so it stays in sync.
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

export const LFM_DIR = '.cache/weights/models/lfm';
export const CARD_TOKEN_LIMIT = 120;
// Fallback when the tokenizer is not on disk (CI): the shipped cards run about 3.3 characters per token, so
// 395 characters is about 120 tokens. shortcut: a proxy; the real count runs whenever the weights are present.
export const CARD_CHAR_CAP = 395;
export const MIN_REPLY_WORDS = 2;

/** Token count by the LFM tokenizer, or null when the tokenizer files are not in `dir`. */
export async function cardTokens(card: string, dir = LFM_DIR): Promise<number | null> {
  if (!existsSync(join(dir, 'tokenizer.json')) || !existsSync(join(dir, 'tokenizer_config.json'))) return null;
  const { PreTrainedTokenizer } = await import('@huggingface/transformers');
  const j = (f: string) => JSON.parse(readFileSync(join(dir, f), 'utf8'));
  return new PreTrainedTokenizer(j('tokenizer.json'), j('tokenizer_config.json')).encode(card).length;
}

const words = (t: string): string[] => t.toLowerCase().match(/[a-z0-9']+/g) ?? [];

/**
 * Words of the card that are not an example line the contact may say: everything outside quotes (handle, role,
 * disposition, style) and the whole of any legacy `never says:` line, minus words also spoken in a quoted example.
 */
export function scaffoldWords(card: string): Set<string> {
  const lines = card.split('\n');
  const spoken = lines.filter((l) => !/^never says:/i.test(l));
  const quoted = new Set(words([...spoken.join('\n').matchAll(/"([^"]*)"/g)].map((m) => m[1]).join(' ')));
  const scaffold = [...spoken.map((l) => l.replace(/"[^"]*"/g, ' ')), ...lines.filter((l) => /^never says:/i.test(l))];
  return new Set(words(scaffold.join('\n')).filter((w) => !quoted.has(w)));
}

/** True when the reply is only words copied from the card's scaffolding, e.g. "relax" or "distant". */
export function copiesCardWords(text: string, card: string): boolean {
  const w = words(text);
  const scaffold = scaffoldWords(card);
  return w.length > 0 && w.every((x) => scaffold.has(x));
}

/** True when the reply is shorter than MIN_REPLY_WORDS and is not one of the authored fixed lines. */
export function tooShort(text: string, authored: readonly string[] = []): boolean {
  const norm = (s: string) => words(s).join(' ');
  return words(text).length < MIN_REPLY_WORDS && !authored.some((a) => norm(a) === norm(text));
}
