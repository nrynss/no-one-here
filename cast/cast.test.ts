import { describe, it, expect } from 'vitest';
import { buildPrompt, sample, generateTokens, SAMPLE_OPTS, type GenerateDeps } from './generate.js';
import { chooseShard, verifySha256, sha256Hex } from './init.js';
import { handleRequest, type CastRequest, type CastResponse, type WorkerDeps } from './protocol.js';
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
        '<|im_start|>assistant\n',
    );
  });
  it('adds the authorised fragment to the system turn', () => {
    const p = buildPrompt({ ...opts, authorisedFragment: { id: 'f', medium: 'chat', value: 'the code is red', verified: false } });
    expect(p).toContain('the code is red');
    expect(p.indexOf('the code is red')).toBeLessThan(p.indexOf('<|im_end|>'));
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
  const manifest = {
    models: [
      { id: 'lfm-f16', path: 'a', sha256: 'TBD', sizeBytes: 1, condition: 'shader-f16' },
      { id: 'lfm-q4', path: 'b', sha256: 'TBD', sizeBytes: 1 },
      { id: 'kokoro', path: 'c', sha256: 'TBD', sizeBytes: 1 },
    ],
  };
  it('chooses the shard by shader-f16', () => {
    expect(chooseShard(manifest, true).id).toBe('lfm-f16');
    expect(chooseShard(manifest, false).id).toBe('lfm-q4');
  });
  it('verifies SHA-256 and rejects mismatches and TBD', async () => {
    const buf = new TextEncoder().encode('abc').buffer as ArrayBuffer;
    const hex = await sha256Hex(buf);
    expect(hex).toBe('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
    await expect(verifySha256(buf, hex, 'x')).resolves.toBeUndefined();
    await expect(verifySha256(buf, 'TBD', 'x')).rejects.toThrow('corruption');
  });
});

describe('handleRequest', () => {
  const run = async (req: CastRequest, deps: Partial<WorkerDeps>) => {
    const out: CastResponse[] = [];
    await handleRequest(req, { generate: async function* () {}, dispose() {}, ...deps }, (r) => out.push(r));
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
  it('dispose posts dispose and terminates', () => {
    const f = fakeWorker(() => {});
    new CastClient(f.w).dispose();
    expect(f.sent).toEqual([{ type: 'dispose' }]);
    expect(f.isTerminated()).toBe(true);
  });
});
