import { createStreamFilter } from '../core/filter/index.js';
import type { GenerateOpts } from './harness.js';

export interface SampleOpts {
  temperature: number;
  topK: number;
  repetitionPenalty: number;
}

export const SAMPLE_OPTS: SampleOpts = { temperature: 0.1, topK: 50, repetitionPenalty: 1.05 };

/** Same string as ECHO_ID in core/contracts (a test pins them together); not imported, to keep the worker bundle light. */
export const ECHO_FRAGMENT_ID = 'ECHO';

// What a contact that speaks first answers: the player logging on.
export const ARRIVAL = 'who is this?';

// LFM2 chat format. Contact turns are the assistant, player turns are the user.
export function buildPrompt(opts: GenerateOpts): string {
  let system = opts.characterCard;
  const f = opts.authorisedFragment;
  // The model gets the fragment's cue (what to point at, no group), never its value: the group stays in the document.
  // The echo is the one exception: its value is the player's own words, with a word swapped (core/contracts ECHO_ID).
  const said = f && (f.id === ECHO_FRAGMENT_ID ? f.value : f.cue);
  if (said) system += `\n\nYou may now tell the player this, in your own words: ${said}`;
  const turn = (role: string, text: string) => `<|im_start|>${role}\n${text}<|im_end|>\n`;
  let out = '<|startoftext|>' + turn('system', system);
  for (const t of opts.conversationHistory) {
    out += turn(t.role === 'contact' ? 'assistant' : 'user', t.content);
  }
  // A prompt must end on a player turn. With none after the last contact turn (a contact speaks first,
  // two contacts in a row, or the HISTORY window starts on a contact), the 350M model carries on the
  // card itself ("lowers", "handle: ..."), so the player's arrival is the turn it answers.
  // It lives in this string only: it never reaches history, save, echo, parser or contracts.
  const last = opts.conversationHistory[opts.conversationHistory.length - 1];
  if (!last || last.role === 'contact') out += turn('user', ARRIVAL);
  return out + '<|im_start|>assistant\n';
}

// Picks a token id. `recent` are ids already seen (prompt + output), penalised.
// `rand` returns [0,1); injectable for tests.
// shortcut: top-K is a linear scan per candidate (O(V*K)); fine for a 65k vocab at <=60 tokens, heapify if profiling says so.
export function sample(
  logits: ArrayLike<number>,
  recent: Iterable<number>,
  o: SampleOpts = SAMPLE_OPTS,
  rand: () => number = Math.random,
): number {
  const seen = new Set(recent);
  const adj = (i: number) => {
    const v = logits[i];
    return seen.has(i) ? (v > 0 ? v / o.repetitionPenalty : v * o.repetitionPenalty) : v;
  };
  const top: { i: number; v: number }[] = [];
  for (let i = 0; i < logits.length; i++) {
    const v = adj(i);
    if (top.length < o.topK) top.push({ i, v });
    else {
      let min = 0;
      for (let k = 1; k < top.length; k++) if (top[k].v < top[min].v) min = k;
      if (v > top[min].v) top[min] = { i, v };
    }
  }
  if (o.temperature <= 0) return top.reduce((a, b) => (b.v > a.v ? b : a)).i;
  const max = Math.max(...top.map((t) => t.v));
  if (!Number.isFinite(max)) return top[0].i; // all -Infinity or NaN: nothing to weigh, take the first candidate
  const w = top.map((t) => Math.exp((t.v - max) / o.temperature));
  let r = rand() * w.reduce((a, b) => a + b, 0);
  for (let k = 0; k < top.length; k++) {
    r -= w[k];
    if (r < 0) return top[k].i;
  }
  return top[top.length - 1].i;
}

export interface StepResult<C> {
  logits: ArrayLike<number>;
  cache: C;
}

export interface GenerateDeps<C> {
  encode(text: string): number[];
  decode(id: number): string;
  eosIds: ReadonlySet<number>;
  initialCache(): C;
  // First call gets the whole prompt, later calls get one new id. The cache carries the rest.
  step(inputIds: number[], cache: C, pastLength: number): Promise<StepResult<C>>;
  denylist: string[];
  rand?: () => number;
  isCancelled?: () => boolean; // checked before every step
}

export async function* generateTokens<C>(opts: GenerateOpts, d: GenerateDeps<C>): AsyncGenerator<string> {
  const ids = d.encode(buildPrompt(opts));
  const recent = new Set(ids);
  const filter = createStreamFilter(d.denylist);
  let cache = d.initialCache();
  let input = ids;
  let past = 0;
  for (let i = 0; i < opts.maxTokens; i++) {
    if (d.isCancelled?.()) return;
    const r = await d.step(input, cache, past);
    cache = r.cache;
    past += input.length;
    const id = sample(r.logits, recent, SAMPLE_OPTS, d.rand);
    if (d.eosIds.has(id)) break;
    recent.add(id);
    input = [id];
    const safe = filter.push(d.decode(id));
    if (safe) yield safe;
  }
  const tail = filter.flush();
  if (tail) yield tail;
}
