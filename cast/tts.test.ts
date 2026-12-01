import { describe, expect, it, vi } from 'vitest';
import { buildVoiceRegistry, speakable } from './voices.js';
import { createTtsHandler, prepare, warmUp, type Splitter, type TtsRequest, type TtsResponse } from './tts-protocol.js';
import { TtsClient, type TtsWorkerLike } from './tts-client.js';
import { createVerifiedFetch, mapKokoroUrl } from './tts-assets.js';
import { HISS_GAIN, TelephoneFilter, type AudioContextLike } from '../shell/audio/TelephoneFilter.js';
import { filterToken } from '../core/filter/index.js';
import { generate } from '../core/case/generator.js';
import { sha256Hex } from './init.js';

describe('voice registry', () => {
  it('maps every generated contact to its own voice, for many seeds', () => {
    for (let seed = 0; seed < 20; seed++) {
      const g = generate(seed);
      const reg = buildVoiceRegistry(g.contacts);
      expect(reg.size).toBe(g.contacts.length);
      expect(new Set(reg.values()).size).toBe(reg.size);
    }
  });
  it('rejects a shared voice and an unknown voice', () => {
    expect(() => buildVoiceRegistry([{ id: 'a', voiceId: 'am_onyx' }, { id: 'b', voiceId: 'am_onyx' }])).toThrow(/share voice/);
    expect(() => buildVoiceRegistry([{ id: 'a', voiceId: 'zz_nobody' }])).toThrow(/not a shipped/);
  });
});

describe('relay code in voice', () => {
  it('reads a three-digit group digit by digit', () => {
    expect(speakable('group 971 first')).toBe('group 9, 7, 1, first');
    expect(speakable('call 5550142')).toBe('call 5550142');
  });
  it('the filter rewrites the whole code and keeps two groups', () => {
    expect(filterToken('086-971-314', [])).not.toContain('971');
    expect(filterToken('086 971', [])).toBe('086 971');
  });
});

// A splitter that yields one sentence per full stop.
function fakeDeps(sink: { voices: string[] }) {
  return {
    createSplitter(): Splitter {
      const sp = { text: '', closed: false, push(...t: string[]) { sp.text += t.join(''); }, close() { sp.closed = true; } };
      return sp;
    },
    async *stream(splitter: Splitter, voice: string) {
      sink.voices.push(voice);
      const s = splitter as unknown as { text: string; closed: boolean };
      while (!s.closed) await new Promise((r) => setTimeout(r, 1)); // like the real splitter, wait for the end of the text
      for (const sentence of s.text.split('.').filter((x) => x.trim())) yield new Float32Array(sentence.trim().length);
    },
  };
}

describe('prepare', () => {
  it('raises the first letter of each lowercase sentence so the splitter can cut there', () => {
    expect(prepare('i was here. you know me? yes')).toBe('i was here. You know me? Yes');
  });
});

describe('tts handler', () => {
  const contacts = [{ id: 'ally', voiceId: 'bm_george' }, { id: 'watcher', voiceId: 'am_onyx' }];
  it('posts one chunk per sentence then done', async () => {
    const out: TtsResponse[] = [];
    const sink = { voices: [] as string[] };
    const h = createTtsHandler(fakeDeps(sink), (r) => out.push(r));
    await h({ type: 'contacts', contacts });
    await h({ type: 'speak', id: '1', voiceId: 'am_onyx' });
    await h({ type: 'text', id: '1', text: 'hello th' });
    await h({ type: 'text', id: '1', text: 'ere. bye.' });
    await h({ type: 'end', id: '1' });
    await new Promise((r) => setTimeout(r, 5));
    expect(out.map((r) => r.type)).toEqual(['audioChunk', 'audioChunk', 'done']);
    expect(sink.voices).toEqual(['am_onyx']);
  });
  it('rewrites a three-digit group even when it is split across tokens', async () => {
    const pushed: string[] = [];
    let closed = false;
    const deps = {
      createSplitter: () => ({ push: (...t: string[]) => pushed.push(...t), close: () => { closed = true; } }),
      async *stream() { while (!closed) await new Promise((r) => setTimeout(r, 1)); },
    };
    const h = createTtsHandler(deps, () => {});
    await h({ type: 'contacts', contacts });
    await h({ type: 'speak', id: '1', voiceId: 'am_onyx' });
    for (const text of ['the group is 9', '7', '1 ok.', ' and 31', '4']) await h({ type: 'text', id: '1', text });
    await h({ type: 'end', id: '1' });
    expect(pushed.join('')).toBe('the group is 9, 7, 1, ok. And 3, 1, 4,');
  });
  it('refuses a voice no contact owns, and posts nothing for a cancelled line', async () => {
    const out: TtsResponse[] = [];
    const h = createTtsHandler(fakeDeps({ voices: [] }), (r) => out.push(r));
    await h({ type: 'contacts', contacts });
    await h({ type: 'speak', id: '1', voiceId: 'af_sky' });
    expect(out[0]).toMatchObject({ type: 'error', id: '1' });
    out.length = 0;
    await h({ type: 'speak', id: '2', voiceId: 'am_onyx' });
    await h({ type: 'text', id: '2', text: 'one. two.' });
    await h({ type: 'cancel', id: '2' });
    await new Promise((r) => setTimeout(r, 5));
    expect(out).toEqual([]);
  });
  it('reports a registry clash as an init-level error', async () => {
    const out: TtsResponse[] = [];
    const h = createTtsHandler(fakeDeps({ voices: [] }), (r) => out.push(r));
    await h({ type: 'contacts', contacts: [{ id: 'a', voiceId: 'am_onyx' }, { id: 'b', voiceId: 'am_onyx' }] });
    expect(out[0]).toMatchObject({ type: 'error', id: '' });
  });
});

// Fake Web Audio: records nodes and connections.
function fakeCtx() {
  const edges: [string, string][] = [];
  const started: { when?: number; loop: boolean; kind: string }[] = [];
  let n = 0;
  const node = (kind: string, extra: Record<string, unknown> = {}): any => {
    const self: any = { kind, id: `${kind}${n++}`, connect(d: { id: string }) { edges.push([self.id, d.id]); }, ...extra };
    return self;
  };
  const destination = node('dest');
  const ctx: any = {
    currentTime: 1,
    state: 'suspended',
    destination,
    resumed: 0,
    async resume() { this.resumed++; this.state = 'running'; },
    createBuffer: (_c: number, length: number, rate: number) => {
      const data = new Float32Array(length);
      return { duration: length / rate, copyToChannel: (s: Float32Array) => data.set(s), getChannelData: () => data, data };
    },
    createBufferSource: () => {
      const s = node('src', { buffer: null, loop: false, start(when?: number) { started.push({ when, loop: s.loop, kind: s.id }); }, stop() {} });
      return s;
    },
    createGain: () => node('gain', { gain: { value: 1 } }),
    createBiquadFilter: () => node('bandpass', { type: '', frequency: { value: 0 }, Q: { value: 0 } }),
    createDynamicsCompressor: () => node('comp'),
  };
  return { ctx: ctx as AudioContextLike & { resumed: number }, edges, started, destination };
}

describe('TelephoneFilter node graph', () => {
  it('wires input and hiss into a 300-3400 Hz bandpass, then compressor, then destination', () => {
    const { ctx, edges, destination } = fakeCtx();
    const f = new TelephoneFilter(ctx);
    const to = (id: string) => edges.filter((e) => e[1] === id).map((e) => e[0]);
    const band = edges.find(([, b]) => b.startsWith('bandpass'))![1];
    const comp = edges.find(([a]) => a === band)![1];
    expect(comp).toMatch(/^comp/);
    expect(edges).toContainEqual([comp, destination.id]);
    expect(to(band)).toHaveLength(2);
    f.open();
    const hissGain = to(band).find((id) => to(id).length === 1 && to(id)[0]!.startsWith('src'));
    expect(hissGain).toBeDefined();
  });
  it('sets the bandpass centre and Q from 300-3400 Hz and the hiss gain to 0.03', () => {
    const { ctx } = fakeCtx();
    const made: Record<string, { gain?: { value: number }; frequency?: { value: number }; Q?: { value: number }; type?: string }[]> = {};
    const c = ctx as any;
    const gain = c.createGain.bind(c);
    const bp = c.createBiquadFilter.bind(c);
    c.createGain = () => { const g = gain(); (made.gain ??= []).push(g); return g; };
    c.createBiquadFilter = () => { const b = bp(); (made.bp ??= []).push(b); return b; };
    new TelephoneFilter(ctx);
    const b = made.bp![0]!;
    expect(b.type).toBe('bandpass');
    expect(b.frequency!.value).toBeCloseTo(Math.sqrt(300 * 3400), 3);
    expect(b.Q!.value).toBeCloseTo(Math.sqrt(300 * 3400) / 3100, 3);
    expect(made.gain!.map((g) => g.gain!.value)).toContain(HISS_GAIN);
  });
  it('process keeps the samples; play resumes the context, starts looped noise once, and queues buffers back to back', async () => {
    const { ctx, started } = fakeCtx();
    const f = new TelephoneFilter(ctx);
    const a = f.process(new Float32Array(24000), 24000);
    const b = f.process(new Float32Array(12000), 24000);
    expect(a.duration).toBe(1);
    expect(await f.play(a)).toBe(2);
    expect(await f.play(b)).toBe(2.5);
    expect(ctx.resumed).toBe(1);
    expect(started.filter((s) => s.loop)).toHaveLength(1);
    expect(started.filter((s) => !s.loop).map((s) => s.when)).toEqual([1, 2]);
  });
});

describe('TtsClient routing', () => {
  function setup() {
    const sent: TtsRequest[] = [];
    const worker: TtsWorkerLike = { postMessage: (m) => sent.push(m), onmessage: null, terminate() {} };
    const log: string[] = [];
    const line = {
      process: (pcm: Float32Array) => { log.push(`process ${pcm.length}`); return { duration: 0 } as never; },
      play: async () => { log.push('play'); return 0; },
    };
    const client = new TtsClient(worker, line);
    const reply = (m: TtsResponse) => worker.onmessage!({ data: m });
    return { sent, client, reply, log };
  }
  async function* tokens(...t: string[]) { for (const x of t) yield x; }

  it('sends speak, text, end in order and resolves on done', async () => {
    const { sent, client, reply } = setup();
    reply({ type: 'ready' });
    const p = client.speak('am_onyx', tokens('he', 'llo'));
    await new Promise((r) => setTimeout(r, 0));
    expect(sent.map((m) => m.type)).toEqual(['speak', 'text', 'text', 'end']);
    reply({ type: 'done', id: '0' });
    await p;
  });
  it('speak() resolves when the last chunk has finished playing, not when synthesis is done', async () => {
    vi.useFakeTimers();
    try {
      const clock = { t: 10 }; // the context clock stands still; 2 s of audio are queued
      const worker: TtsWorkerLike = { postMessage() {}, onmessage: null, terminate() {} };
      const line = {
        process: () => ({ duration: 2 }) as never,
        play: async () => 12, // the chunk ends at 12 on the context clock
        get now() { return clock.t; },
      };
      const client = new TtsClient(worker, line);
      const reply = (m: TtsResponse) => worker.onmessage!({ data: m });
      reply({ type: 'ready' });
      let resolved = false;
      const p = client.speak('am_onyx', tokens('hi')).then(() => (resolved = true));
      await vi.advanceTimersByTimeAsync(0);
      reply({ type: 'audioChunk', id: '0', pcm: new Float32Array(3), sampleRate: 24000 } as never);
      reply({ type: 'done', id: '0' } as never);
      await vi.advanceTimersByTimeAsync(1900);
      expect(resolved).toBe(false); // synthesis is done, audio is not
      await vi.advanceTimersByTimeAsync(200);
      await p;
      expect(resolved).toBe(true);
    } finally {
      vi.useRealTimers();
    }
  });

  it('onStart fires when the first sound starts, not when the line ends', async () => {
    vi.useFakeTimers();
    try {
      const worker: TtsWorkerLike = { postMessage() {}, onmessage: null, terminate() {} };
      const line = {
        process: () => ({ duration: 1 }) as never,
        play: async () => 3, // the chunk is queued behind earlier sound: it plays from 2 s to 3 s
        get now() { return 0; },
      };
      const client = new TtsClient(worker, line);
      const reply = (m: TtsResponse) => worker.onmessage!({ data: m });
      reply({ type: 'ready' });
      const starts: number[] = [];
      const t0 = Date.now();
      const p = client.speak('am_onyx', tokens('hi'), () => starts.push(Date.now() - t0));
      await vi.advanceTimersByTimeAsync(0);
      reply({ type: 'audioChunk', id: '0', pcm: new Float32Array(3), sampleRate: 24000 } as never);
      reply({ type: 'done', id: '0' } as never);
      await vi.advanceTimersByTimeAsync(1900);
      expect(starts).toEqual([]);
      await vi.advanceTimersByTimeAsync(200);
      expect(starts).toEqual([2000]); // once, at the sound start
      await vi.advanceTimersByTimeAsync(1500);
      await p;
      expect(starts).toHaveLength(1);
    } finally {
      vi.useRealTimers();
    }
  });
  it('alive is called on each chunk and while queued sound plays, so a long line never looks stalled (80 s live stall)', async () => {
    vi.useFakeTimers();
    try {
      const t0 = Date.now();
      const clock = () => (Date.now() - t0) / 1000;
      const worker: TtsWorkerLike = { postMessage() {}, onmessage: null, terminate() {} };
      // Synthesis ran ahead: 3 chunks arrive at once and queue 40 s of sound.
      const line = { process: () => ({ duration: 40 }) as never, play: async () => 40, get now() { return clock(); } };
      const client = new TtsClient(worker, line);
      const reply = (m: TtsResponse) => worker.onmessage!({ data: m });
      reply({ type: 'ready' });
      const beats: number[] = [];
      const p = client.speak('am_onyx', tokens('hi'), undefined, () => beats.push(Date.now() - t0));
      await vi.advanceTimersByTimeAsync(0);
      reply({ type: 'audioChunk', id: '0', pcm: new Float32Array(3), sampleRate: 24000 } as never);
      reply({ type: 'done', id: '0' } as never);
      await vi.advanceTimersByTimeAsync(41_000);
      await p;
      expect(beats.length).toBeGreaterThan(5);
      const gaps = beats.slice(1).map((b, i) => b - beats[i]!);
      expect(Math.max(...gaps, beats[0]!)).toBeLessThan(30_000); // the turn lock stalls at 30 s
    } finally {
      vi.useRealTimers();
    }
  });
  it('alive stays silent when nothing arrives and nothing plays (a dead worker still stalls the lock)', async () => {
    vi.useFakeTimers();
    try {
      const worker: TtsWorkerLike = { postMessage() {}, onmessage: null, terminate() {} };
      const line = { process: () => ({ duration: 1 }) as never, play: async () => 0, get now() { return 0; } };
      const client = new TtsClient(worker, line);
      worker.onmessage!({ data: { type: 'ready' } });
      let n = 0;
      void client.speak('am_onyx', tokens('hi'), undefined, () => n++).catch(() => {});
      await vi.advanceTimersByTimeAsync(60_000);
      expect(n).toBe(0);
    } finally {
      vi.useRealTimers();
    }
  });
  it('speakLine passes alive on to live speech, and keeps it alive while a pack clip plays', async () => {
    vi.useFakeTimers();
    try {
      const t0 = Date.now();
      const worker: TtsWorkerLike = { postMessage() {}, onmessage: null, terminate() {} };
      const line = { process: () => ({ duration: 40 }) as never, play: async () => 40, get now() { return (Date.now() - t0) / 1000; } };
      const client = new TtsClient(worker, line, { get: async () => new Float32Array(2) });
      let n = 0;
      const p = client.speakLine('am_onyx', 'hello', undefined, () => n++);
      await vi.advanceTimersByTimeAsync(41_000);
      await p;
      expect(n).toBeGreaterThanOrEqual(7);
    } finally {
      vi.useRealTimers();
    }
  });
  it('onStart still fires once when the line ends with no sound or fails', async () => {
    const { client, reply } = setup();
    reply({ type: 'ready' });
    let n = 0;
    const p = client.speak('am_onyx', tokens('hi'), () => n++);
    await new Promise((r) => setTimeout(r, 0));
    reply({ type: 'done', id: '0' });
    await p;
    expect(n).toBe(1);
    const q = client.speak('am_onyx', tokens('x'), () => n++);
    await new Promise((r) => setTimeout(r, 0));
    reply({ type: 'error', id: '1', message: 'boom' });
    await expect(q).rejects.toThrow('boom');
    expect(n).toBe(2);
  });
  it('speakLine from the pack calls onStart at the sound start', async () => {
    vi.useFakeTimers();
    try {
      const worker: TtsWorkerLike = { postMessage() {}, onmessage: null, terminate() {} };
      const line = { process: () => ({ duration: 1 }) as never, play: async () => 4, get now() { return 0; } };
      const client = new TtsClient(worker, line, { get: async () => new Float32Array(2) });
      let at = -1;
      const t0 = Date.now();
      const p = client.speakLine('am_onyx', 'hello', () => (at = Date.now() - t0));
      await vi.advanceTimersByTimeAsync(2900);
      expect(at).toBe(-1);
      await vi.advanceTimersByTimeAsync(200);
      expect(at).toBe(3000);
      await vi.advanceTimersByTimeAsync(2000);
      await p;
    } finally {
      vi.useRealTimers();
    }
  });

  it('sends every audio chunk through the filter before playing it', async () => {
    const { reply, log } = setup();
    reply({ type: 'audioChunk', id: '0', pcm: new Float32Array(5), sampleRate: 24000 });
    reply({ type: 'audioChunk', id: '0', pcm: new Float32Array(7), sampleRate: 24000 });
    await new Promise((r) => setTimeout(r, 5));
    expect(log).toEqual(['process 5', 'play', 'process 7', 'play']);
  });
  it('rejects speak when the worker reports an error, and cancels when the token stream throws', async () => {
    const { sent, client, reply } = setup();
    reply({ type: 'ready' });
    const p = client.speak('af_sky', tokens('x'));
    await new Promise((r) => setTimeout(r, 0));
    reply({ type: 'error', id: '0', message: 'no voice' });
    await expect(p).rejects.toThrow('no voice');
    async function* bad() { yield 'a'; throw new Error('model died'); }
    await expect(client.speak('am_onyx', bad())).rejects.toThrow('model died');
    expect(sent.at(-1)).toEqual({ type: 'cancel', id: '1' });
  });
});

describe('verified fetch', () => {
  const base = 'https://assets.test/';
  it('maps kokoro-js voice URLs to the asset base', () => {
    expect(mapKokoroUrl('https://huggingface.co/onnx-community/Kokoro-82M-v1.0-ONNX/resolve/main/voices/af_sky.bin', base)).toBe(`${base}models/kokoro/voices/af_sky.bin`);
  });
  it('maps model file URLs to the asset base', () => {
    expect(mapKokoroUrl('https://huggingface.co/kokoro/resolve/main/onnx/model_quantized.onnx', base)).toBe(`${base}models/kokoro/onnx/model_quantized.onnx`);
    expect(mapKokoroUrl('https://example.com/x', base)).toBe('https://example.com/x');
  });
  it('passes a file with the right hash and rejects one with the wrong hash', async () => {
    const body = new TextEncoder().encode('voice bytes');
    const sha = await sha256Hex(body.buffer);
    const get = (async () => new Response(body)) as typeof fetch;
    const ok = createVerifiedFetch(get, base, { models: [{ id: 'v', path: 'models/kokoro/voices/af_sky.bin', sha256: sha, sizeBytes: 11 }] });
    expect((await (await ok('https://huggingface.co/onnx-community/Kokoro-82M-v1.0-ONNX/resolve/main/voices/af_sky.bin')).arrayBuffer()).byteLength).toBe(11);
    const bad = createVerifiedFetch(get, base, { models: [{ id: 'v', path: 'models/kokoro/voices/af_sky.bin', sha256: '0'.repeat(64), sizeBytes: 11 }] });
    await expect(bad(`${base}models/kokoro/voices/af_sky.bin`)).rejects.toThrow(/corruption/);
  });
});

describe('Kokoro warm-up', () => {
  it('runs one synthesis, posts nothing, and takes no client', async () => {
    const sink = { voices: [] as string[] };
    await warmUp(fakeDeps(sink), 'bm_george');
    expect(sink.voices).toEqual(['bm_george']);
  });
});

describe('fallback line from the pack', () => {
  const FALL = "hold on. the line's breaking up.";
  async function* tokens(...t: string[]) { for (const x of t) yield x; }
  function mk(hit: boolean) {
    const sent: TtsRequest[] = [];
    const worker: TtsWorkerLike = { postMessage: (m) => sent.push(m), onmessage: null, terminate() {} };
    const line = { process: () => ({ duration: 0 }) as never, play: async () => 0 };
    const gets: string[] = [];
    const client = new TtsClient(worker, line, { get: async (_v, t) => (gets.push(t), hit ? new Float32Array(2) : null) });
    client.setKnownLines([FALL]);
    worker.onmessage!({ data: { type: 'ready' } });
    return { sent, client, gets };
  }
  it('a stream that is exactly the fallback plays from the pack: no synthesis, no worker traffic', async () => {
    const { sent, client, gets } = mk(true);
    await client.speak('bm_george', tokens('hold on. ', "the line's breaking up. "));
    expect(gets).toEqual([FALL]);
    expect(sent).toEqual([]);
  });
  it('any other stream goes to the worker whole, from its first chunk', async () => {
    const { sent, client } = mk(true);
    const p = client.speak('bm_george', tokens('hold on. ', 'i can hear you.'));
    await new Promise((r) => setTimeout(r, 0));
    expect(sent.filter((m) => m.type === 'text').map((m) => (m as { text: string }).text)).toEqual(['hold on. ', 'i can hear you.']);
    p.catch(() => {});
  });
});
