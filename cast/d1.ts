// d1 soft-parser rung (task 7.6), pure part. The browser glue is in cast.worker.ts.
// d1-omni-600M is a decision model: one forward pass over (state, question) gives option logits,
// no tokens are generated. Prompt layout follows the model repo's prompt.py (noul question, text state).
// It can only answer "does this utterance mean the fact <factKey>?" for a fact key the contract
// already names. It never returns a fragment value and never grants progress; the core decides.
import type { FactKey } from '../core/case/types.js';
import type { Contract } from '../core/parser/index.js';
import type { ClassifyResult } from './protocol.js';

export const D1_MAX_LENGTH = 16384; // config.json max_length
export const D1_NOUL_TEMPERATURE = 1.6663223505020142; // config.json temperatures["noul:2"]
export const D1_MIN_CONFIDENCE = 0.5; // below this the model says "no"; the core applies its own 0.8 bar

export interface D1Tokenizer {
  encode(text: string): number[]; // no special tokens added
  tokenId(token: string): number;
  bosId: number;
}

// <|name|> in caller text becomes <¦name¦>, so an utterance can never forge a delimiter token.
export function escapeSpecial(text: string): string {
  return text.replace(/<\|([A-Za-z0-9_]+)\|>/g, '<¦$1¦>');
}

export interface Encoded {
  ids: number[];
  markers: number[]; // position of each option's <|mask|>: [false, true]
}

const OPTIONS = ['false: no, the statement does not hold', 'true: yes, the statement holds'];

// One noul question over one state. Mirrors prompt.encode() for two options.
export function encodeNoul(tok: D1Tokenizer, state: string, instructions: string, maxLen = D1_MAX_LENGTH): Encoded {
  const enc = (s: string) => tok.encode(escapeSpecial(s));
  const budget = Math.max(96, Math.min(OPTIONS.length * 24 + 32, Math.floor(maxLen / 2)));
  const per = Math.max(2, Math.floor((budget - 3 * OPTIONS.length) / OPTIONS.length));
  const question = [tok.tokenId('<|reserved_8|>'), ...enc(instructions)].slice(0, Math.max(16, budget));
  const markers: number[] = [];
  for (const text of OPTIONS) {
    markers.push(question.length + 1);
    question.push(tok.tokenId('<|reserved_9|>'), tok.tokenId('<|mask|>'), ...enc(' ' + text).slice(0, per), tok.tokenId('<|reserved_10|>'));
  }
  question.push(tok.tokenId('<|reserved_11|>'));
  const room = Math.max(0, maxLen - question.length - 2);
  const stateIds = [tok.tokenId('<|reserved_7|>'), ...enc(state).slice(0, room)];
  const ids = [tok.bosId, ...stateIds, ...question].slice(0, maxLen);
  const shifted = markers.map((m) => m + 1 + stateIds.length);
  if (shifted[shifted.length - 1] >= maxLen) throw new Error('d1: the options do not fit in the context');
  return { ids, markers: shifted };
}

// logits are [false, true]; P(true) after the model's calibration temperature.
export function probTrue(logits: ArrayLike<number>, temperature = D1_NOUL_TEMPERATURE): number {
  const f = logits[0] / temperature;
  const t = logits[1] / temperature;
  const m = Math.max(f, t);
  const ef = Math.exp(f - m);
  const et = Math.exp(t - m);
  return et / (ef + et);
}

// What the model is asked, from the contract's own fact key and keywords (no new vocabulary).
export function describeFact(contract: Contract): string {
  const name = contract.factKey.replace(/[-_]+/g, ' ');
  const examples = [...contract.keywords, ...contract.phrases].slice(0, 6).join(', ');
  return `Does the player's message mean "${name}"?` + (examples ? ` Typical words: ${examples}.` : '');
}

// Runs the model: (state, instructions) -> P(true). Injected so tests need no model.
export type D1Run = (state: string, instructions: string) => Promise<number>;

export async function classifyFact(
  utterance: string,
  factKey: FactKey,
  contract: Contract,
  run: D1Run,
): Promise<ClassifyResult> {
  // The question is only ever about the contract's own fact. Anything else is refused.
  if (contract.factKey !== factKey) return null;
  const confidence = await run(utterance, describeFact(contract));
  return confidence >= D1_MIN_CONFIDENCE ? { factKey, confidence } : null;
}
