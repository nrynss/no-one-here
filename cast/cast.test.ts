import { describe, it, expect } from 'vitest';
import { buildPrompt, ECHO_FRAGMENT_ID, sample, generateTokens, SAMPLE_OPTS, type GenerateDeps } from './generate.js';
import { ECHO_ID } from '../core/contracts/index.js';
import { chooseShard, verifySha256, sha256Hex, cacheDtype, halfToFloat, lastLogits } from './init.js';
import { createHandler, type CastRequest, type CastResponse, type WorkerDeps } from './protocol.js';
import { CastClient, type WorkerLike } from './cast-client.js';
import type { GenerateOpts } from './harness.js';

const opts: GenerateOpts = {
  characterCard: 'You are Dana.',
  conversationHistory: [
    { role: 'player', content: 'hello' },
    { role: 'contact', content: 'who is this' },
  ],
  maxTokens: 10,
};

describe('buildPrompt', () => {
  it('maps roles and ends on an open assistant turn', () => {
    expect(buildPrompt(opts)).toBe(
      '<|startoftext|><|im_start|>system\nYou are Dana.<|im_end|>\n' +
        '<|im_start|>user\nhello<|im_end|>\n<|im_start|>assistant\nwho is this<|im_end|>\n' +
        '<|im_start|>user\nwho is this?<|im_end|>\n<|im_start|>assistant\n',
    );
  });
  it('gives a contact that speaks first a player turn to answer, never a bare system turn', () => {
    // Without it the 350M model continues the card ("lowers", "handle: ...").
    const p = buildPrompt({ ...opts, conversationHistory: [] });
    expect(p).toBe(
      '<|startoftext|><|im_start|>system\nYou are Dana.<|im_end|>\n' +
        '<|im_start|>user\nwho is this?<|im_end|>\n<|im_start|>assistant\n',
    );
  });
  it('adds the arrival turn when the last turn is a contact, e.g. two contacts in a row', () => {
    const p = buildPrompt({ ...opts, conversationHistory: [{ role: 'contact', content: 'a' }, { role: 'contact', content: 'b' }] });
    expect(p.endsWith('<|im_start|>assistant\nb<|im_end|>\n<|im_start|>user\nwho is this?<|im_end|>\n<|im_start|>assistant\n')).toBe(true);
    // A window cut by HISTORY that starts on a contact turn but ends on the player needs nothing added.
    const q = buildPrompt({ ...opts, conversationHistory: [{ role: 'contact', content: 'a' }, { role: 'player', content: 'x' }] });
    expect(q).not.toContain('who is this?');
  });
  it('adds the authorised fragment CUE to the system turn, never its value', () => {
    const f = { id: 'F1', medium: 'fax' as const, value: 'Ledger. Group 314. read them back to front', verified: true, cue: 'a fax came through. open it.' };
    const p = buildPrompt({ ...opts, authorisedFragment: f });
    expect(p).toContain('a fax came through. open it.');
    expect(p.indexOf('a fax came through')).toBeLessThan(p.indexOf('<|im_end|>'));
    expect(p).not.toContain('314');
    expect(p).not.toContain('back to front');
  });
  it('a fragment with no cue adds nothing (the value is never the fallback)', () => {
    const p = buildPrompt({ ...opts, authorisedFragment: { id: 'F9', medium: 'chat', value: 'the code is red', verified: false } });
    expect(p).not.toContain('the code is red');
    expect(p).not.toContain('You may now tell the player');
  });
  it('the echo is the one fragment whose value is said (it is the player\'s own words)', () => {
    const p = buildPrompt({ ...opts, authorisedFragment: { id: ECHO_ID, medium: 'chat', value: 'you said hello there', verified: false } });
    expect(p).toContain('you said hello there');
    expect(ECHO_FRAGMENT_ID).toBe(ECHO_ID); // generate.ts does not import the core; this pins the two together
  });
});

describe('sample', () => {
  it('has the specified defaults', () => {
    expect(SAMPLE_OPTS).toEqual({ temperature: 0.1, topK: 50, repetitionPenalty: 1.05 });
  });
  it('picks the top logit at low temperature', () => {
    expect(sample([0, 1, 9, 2], [], SAMPLE_OPTS, () => 0.5)).toBe(2);
  });
  it('never picks outside the top K', () => {
    const logits = [10, 9, 8, 7, 6, 5];
    for (let r = 0; r < 1; r += 0.05) {
      expect(sample(logits, [], { temperature: 5, topK: 2, repetitionPenalty: 1 }, () => r)).toBeLessThan(2);
    }
  });
  it('survives an all -Infinity row and NaN', () => {
    expect(sample([-Infinity, -Infinity, -Infinity], [], SAMPLE_OPTS, () => 0.5)).toBe(0);
    expect(sample([NaN, NaN], [], SAMPLE_OPTS, () => 0.5)).toBe(0);
    expect(sample([-Infinity, -3, -Infinity], [], SAMPLE_OPTS, () => 0.5)).toBe(1);
  });
  it('penalises repeated ids', () => {
    expect(sample([10, 9.9], [0], { temperature: 0, topK: 2, repetitionPenalty: 1.05 })).toBe(1);
  });
});

// Fake model: emits the scripted ids one per step, as one-hot logits.
function fakeDeps(script: number[], words: Record<number, string>, denylist: string[] = []) {
  const steps: { ids: number[]; past: number; cache: number }[] = [];
  let n = 0;
  const deps: GenerateDeps<number> = {
    encode: () => [100, 101, 102],
    decode: (id) => words[id],
    eosIds: new Set([0]),
    initialCache: () => 0,
    denylist,
    rand: () => 0.5,
    step: async (ids, cache, past) => {
      steps.push({ ids, past, cache });
      const logits = new Array(10).fill(0);
      logits[script[n++]] = 50;
      return { logits, cache: cache + 1 };
    },
  };
  return { deps, steps };
}

describe('generateTokens', () => {
  it('threads the cache, feeds one id per step after the prompt, and stops at EOS', async () => {
    const { deps, steps } = fakeDeps([1, 2, 0, 3], { 1: 'hello ', 2: 'there' });
    let out = '';
    for await (const t of generateTokens(opts, deps)) out += t;
    expect(out).toBe('hello there');
    expect(steps).toEqual([
      { ids: [100, 101, 102], past: 0, cache: 0 },
      { ids: [1], past: 3, cache: 1 },
      { ids: [2], past: 4, cache: 2 },
    ]);
  });
  it('honours maxTokens', async () => {
    const { deps, steps } = fakeDeps([1, 1, 1, 1, 1], { 1: 'a ' });
    for await (const t of generateTokens({ ...opts, maxTokens: 2 }, deps)) void t;
    expect(steps).toHaveLength(2);
  });
  it('filters entities split across tokens', async () => {
    const { deps } = fakeDeps([1, 2, 3, 0], { 1: 'call me at ', 2: 'bob@gmail', 3: '.com ok' });
    let out = '';
    for await (const t of generateTokens(opts, deps)) out += t;
    expect(out).not.toContain('bob@gmail.com');
  });
});

describe('init', () => {
  const m = (id: string, kind: 'graph' | 'data', variant: string, condition?: string) => ({
    id, path: id, sha256: 'TBD', sizeBytes: 1, kind, variant, condition,
  });
  const manifest = {
    models: [
      m('lfm-f16-graph', 'graph', 'q4f16', 'shader-f16'),
      m('lfm-f16-data', 'data', 'q4f16', 'shader-f16'),
      m('lfm-q4-graph', 'graph', 'q4'),
      m('lfm-q4-data', 'data', 'q4'),
      { id: 'kokoro', path: 'c', sha256: 'TBD', sizeBytes: 1 },
    ],
  };
  it('chooses graph and data by shader-f16', () => {
    const f = chooseShard(manifest, true);
    expect([f.graph.id, f.data.id, f.variant]).toEqual(['lfm-f16-graph', 'lfm-f16-data', 'q4f16']);
    const q = chooseShard(manifest, false);
    expect([q.graph.id, q.data.id, q.variant]).toEqual(['lfm-q4-graph', 'lfm-q4-data', 'q4']);
  });
  it('cache dtype follows the variant', () => {
    expect(cacheDtype('q4f16')).toBe('float16');
    expect(cacheDtype('fp16')).toBe('float16');
    expect(cacheDtype('q4')).toBe('float32');
  });
  it('reads float16 logits', () => {
    expect(halfToFloat(0x3c00)).toBe(1);
    expect(halfToFloat(0xc000)).toBe(-2);
    expect(Array.from(lastLogits(Uint16Array.of(0, 0, 0x3c00, 0x4000), 2))).toEqual([1, 2]);
    expect(Array.from(lastLogits(Float32Array.of(9, 8, 7), 2))).toEqual([8, 7]);
  });
  it('verifies SHA-256 and rejects mismatches and TBD', async () => {
    const buf = new TextEncoder().encode('abc').buffer as ArrayBuffer;
    const hex = await sha256Hex(buf);
    expect(hex).toBe('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
    await expect(verifySha256(buf, hex, 'x')).resolves.toBeUndefined();
    await expect(verifySha256(buf, 'TBD', 'x')).rejects.toThrow('corruption');
  });
});

describe('createHandler', () => {
  const run = async (req: CastRequest, deps: Partial<WorkerDeps>) => {
    const out: CastResponse[] = [];
    const h = createHandler({ generate: async function* () {}, dispose() {}, ...deps }, (r) => out.push(r));
    await h(req);
    return out;
  };
  it('streams token then done', async () => {
    const out = await run(
      { type: 'generate', id: '1', opts },
      { generate: async function* () { yield 'a'; yield 'b'; } },
    );
    expect(out).toEqual([
      { type: 'token', id: '1', token: 'a' },
      { type: 'token', id: '1', token: 'b' },
      { type: 'done', id: '1' },
    ]);
  });
  it('posts error when generation throws', async () => {
    const out = await run(
      { type: 'generate', id: '1', opts },
      { generate: async function* () { throw new Error('boom'); } },
    );
    expect(out).toEqual([{ type: 'error', id: '1', message: 'boom' }]);
  });
  it('classify answers null with no classifier, and passes a result through', async () => {
    const req: CastRequest = { type: 'classify', id: '2', utterance: 'u', factKey: 'k', contract: {} as never };
    expect(await run(req, {})).toEqual([{ type: 'classified', id: '2', result: null }]);
    const r = { factKey: 'k', confidence: 0.9 };
    expect(await run(req, { classify: async () => r })).toEqual([{ type: 'classified', id: '2', result: r }]);
  });
  it('dispose calls deps.dispose', async () => {
    let called = false;
    await run({ type: 'dispose' }, { dispose: () => { called = true; } });
    expect(called).toBe(true);
  });
  it('never runs two requests at once', async () => {
    let active = 0;
    let maxActive = 0;
    const out: CastResponse[] = [];
    const h = createHandler(
      {
        dispose() {},
        generate: async function* () {
          active++;
          maxActive = Math.max(maxActive, active);
          await new Promise((r) => setTimeout(r, 5));
          yield 'x';
          active--;
        },
        classify: async () => {
          active++;
          maxActive = Math.max(maxActive, active);
          await new Promise((r) => setTimeout(r, 5));
          active--;
          return null;
        },
      },
      (r) => out.push(r),
    );
    const c = { type: 'classify', id: 'c', utterance: '', factKey: 'k', contract: {} as never } as const;
    await Promise.all([
      h({ type: 'generate', id: 'a', opts }),
      h({ type: 'generate', id: 'b', opts }),
      h(c),
    ]);
    expect(maxActive).toBe(1);
    expect(out.map((r) => r.type)).toEqual(['token', 'done', 'token', 'done', 'classified']);
  });
  it('cancel stops a running generation and skips a queued one', async () => {
    const out: CastResponse[] = [];
    let produced = 0;
    const h = createHandler(
      {
        dispose() {},
        generate: async function* () {
          for (let i = 0; i < 100; i++) {
            await new Promise((r) => setTimeout(r, 1));
            produced++;
            yield 't';
          }
        },
      },
      (r) => out.push(r),
    );
    const a = h({ type: 'generate', id: 'a', opts });
    const b = h({ type: 'generate', id: 'b', opts });
    await new Promise((r) => setTimeout(r, 10));
    void h({ type: 'cancel', id: 'a' });
    void h({ type: 'cancel', id: 'b' });
    await Promise.all([a, b]);
    expect(produced).toBeLessThan(100);
    expect(out.some((r) => r.type === 'done')).toBe(false);
    expect(out.every((r) => r.type !== 'ready' && r.type !== 'progress' && r.id === 'a')).toBe(true);
  });
});

function fakeWorker(reply: (req: CastRequest, send: (r: CastResponse) => void) => void) {
  const sent: CastRequest[] = [];
  let terminated = false;
  const w: WorkerLike = {
    onmessage: null,
    postMessage(req) {
      sent.push(req);
      queueMicrotask(() => reply(req, (data) => w.onmessage?.({ data })));
    },
    terminate() {
      terminated = true;
    },
  };
  return { w, sent, isTerminated: () => terminated };
}

describe('CastClient', () => {
  it('waits for ready, yields tokens in order, ends on done', async () => {
    const f = fakeWorker((req, send) => {
      if (req.type !== 'generate') return;
      send({ type: 'token', id: req.id, token: 'x' });
      send({ type: 'token', id: req.id, token: 'y' });
      send({ type: 'done', id: req.id });
    });
    const c = new CastClient(f.w, ['bob']);
    const got: string[] = [];
    const p = (async () => { for await (const t of c.generate(opts)) got.push(t); })();
    await Promise.resolve();
    expect(f.sent).toHaveLength(0); // not ready yet
    f.w.onmessage?.({ data: { type: 'ready' } });
    await p;
    expect(got).toEqual(['x', 'y']);
    expect(f.sent[0]).toMatchObject({ type: 'generate', denylist: ['bob'] });
  });
  it('throws on a worker error', async () => {
    const f = fakeWorker((req, send) => send({ type: 'error', id: (req as { id: string }).id, message: 'bad' }));
    const c = new CastClient(f.w);
    f.w.onmessage?.({ data: { type: 'ready' } });
    await expect((async () => { for await (const t of c.generate(opts)) void t; })()).rejects.toThrow('bad');
  });
  it('rejects ready() on init failure', async () => {
    const f = fakeWorker(() => {});
    const c = new CastClient(f.w);
    f.w.onmessage?.({ data: { type: 'error', id: '', message: 'file corruption detected: x' } });
    await expect(c.ready()).rejects.toThrow('corruption');
  });
  it('sends cancel when the consumer breaks early, and not after done', async () => {
    const f = fakeWorker((req, send) => {
      if (req.type !== 'generate') return;
      send({ type: 'token', id: req.id, token: 'x' });
      send({ type: 'token', id: req.id, token: 'y' });
      if (req.id === '1') send({ type: 'done', id: req.id });
    });
    const c = new CastClient(f.w);
    f.w.onmessage?.({ data: { type: 'ready' } });
    for await (const t of c.generate(opts)) { void t; break; }
    expect(f.sent.at(-1)).toEqual({ type: 'cancel', id: '0' });
    for await (const t of c.generate(opts)) void t;
    expect(f.sent.filter((r) => r.type === 'cancel')).toHaveLength(1);
  });
  it('classify resolves with the worker answer and rejects on a worker error', async () => {
    const contract = { factKey: 'greeting', keywords: ['hi'], phrases: [], phoneticCodes: [] };
    const f = fakeWorker((req, send) => {
      if (req.type !== 'classify') return;
      if (req.utterance === 'boom') send({ type: 'error', id: req.id, message: 'd1 down' });
      else send({ type: 'classified', id: req.id, result: { factKey: 'greeting', confidence: 0.9 } });
    });
    const c = new CastClient(f.w);
    f.w.onmessage?.({ data: { type: 'ready' } });
    expect(await c.classify('howdy', 'greeting', contract)).toEqual({ factKey: 'greeting', confidence: 0.9 });
    await expect(c.classify('boom', 'greeting', contract)).rejects.toThrow('d1 down');
  });
  it('dispose rejects open streams', async () => {
    const f = fakeWorker(() => {});
    const c = new CastClient(f.w);
    f.w.onmessage?.({ data: { type: 'ready' } });
    const p = (async () => { for await (const t of c.generate(opts)) void t; })();
    await new Promise((r) => setTimeout(r, 5));
    c.dispose();
    await expect(p).rejects.toThrow('disposed');
  });
  it('dispose rejects classify and generate calls still waiting for ready', async () => {
    const f = fakeWorker(() => {});
    const c = new CastClient(f.w);
    const contract = { factKey: 'greeting', keywords: ['hi'], phrases: [], phoneticCodes: [] };
    const a = c.classify('hi', 'greeting', contract);
    const b = (async () => { for await (const t of c.generate(opts)) void t; })();
    c.dispose();
    await expect(a).rejects.toThrow('disposed');
    await expect(b).rejects.toThrow('disposed');
    expect(f.sent.some((r) => r.type === 'classify' || r.type === 'generate')).toBe(false);
  });
  it('a call made after ready resolved but before dispose does not send', async () => {
    const f = fakeWorker(() => {});
    const c = new CastClient(f.w);
    const contract = { factKey: 'greeting', keywords: ['hi'], phrases: [], phoneticCodes: [] };
    f.w.onmessage?.({ data: { type: 'ready' } });
    const a = c.classify('hi', 'greeting', contract);
    c.dispose();
    await expect(a).rejects.toThrow('disposed');
    expect(f.sent.some((r) => r.type === 'classify')).toBe(false);
  });
  it('dispose posts dispose and terminates', () => {
    const f = fakeWorker(() => {});
    new CastClient(f.w).dispose();
    expect(f.sent).toEqual([{ type: 'dispose' }]);
    expect(f.isTerminated()).toBe(true);
  });
});
