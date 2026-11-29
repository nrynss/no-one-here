import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import fc from 'fast-check';
import { createRingBuffer, Resampler, RingReader, RingWriter } from '../shell/audio/ring.js';
import { pump, Segmenter, SttPipeline, VAD_WINDOW, type SttDeps, type SttRequest, type SttResponse } from './stt-protocol.js';
import { routeToCore, SttClient, type SttWorkerLike } from './stt-client.js';
import { createSttFetch, sttWasmPaths } from './stt-assets.js';
import { sha256Hex, verifySha256 } from './init.js';
import { GameCore } from '../core/contracts/index.js';
import { generate } from '../core/case/generator.js';
import type { SaveState } from '../core/case/types.js';
import { buildPhoneticIndex, matchPhonetic } from '../core/parser/phonetic.js';

const win = (v: number) => new Float32Array(VAD_WINDOW).fill(v);
const tone = (n: number, amp: number) => Float32Array.from({ length: n }, (_, i) => amp * Math.sin(i * 0.3));

describe('ring buffer', () => {
  it('hands samples from writer to reader in order, across the wrap', () => {
    const sab = createRingBuffer(8);
    const w = new RingWriter(sab);
    const r = new RingReader(sab);
    const out = new Float32Array(4);
    let next = 0;
    for (let round = 0; round < 10; round++) {
      expect(w.write(Float32Array.from([next, next + 1, next + 2, next + 3]))).toBe(4);
      expect(r.read(out)).toBe(true);
      expect([...out]).toEqual([next, next + 1, next + 2, next + 3]);
      next += 4;
    }
  });
  it('does not read a partial window, and drops the newest samples when full', () => {
    const sab = createRingBuffer(8);
    const w = new RingWriter(sab);
    const r = new RingReader(sab);
    expect(w.write(Float32Array.of(1, 2, 3))).toBe(3);
    expect(r.read(new Float32Array(4))).toBe(false);
    expect(w.write(new Float32Array(10).fill(9))).toBe(5);
    r.clear();
    expect(r.available()).toBe(0);
  });
  it('rejects a capacity that is not a power of two', () => {
    expect(() => createRingBuffer(100)).toThrow();
  });
});

describe('resampler', () => {
  it('turns 48 kHz into 16 kHz, keeping a steady level and the count, across call boundaries', () => {
    const rs = new Resampler(48000, 16000);
    const a = rs.process(new Float32Array(100).fill(0.5));
    const b = rs.process(new Float32Array(98).fill(0.5));
    expect(a.length + b.length).toBe(66);
    for (const x of [...a, ...b]) expect(x).toBeCloseTo(0.5, 5);
  });
  it('handles a rate that does not divide evenly (44.1 kHz)', () => {
    const out = new Resampler(44100, 16000).process(new Float32Array(44100).fill(1));
    expect(Math.abs(out.length - 16000)).toBeLessThanOrEqual(1);
  });
});

describe('segmenter', () => {
  const seg = () => new Segmenter({ startProb: 0.5, endProb: 0.35, minSilenceMs: 96, minSpeechMs: 64, padMs: 64, maxClipMs: 640 });
  it('cuts a clip with a little lead-in at the end of speech', () => {
    const s = seg();
    const got: (Float32Array | null)[] = [];
    for (const [v, p] of [[0.1, 0], [0.1, 0], [0.1, 0], [0.7, 0.9], [0.7, 0.9], [0.7, 0.9], [0.1, 0], [0.1, 0], [0.1, 0]] as const) got.push(s.push(win(v), p));
    const clips = got.filter(Boolean) as Float32Array[];
    expect(clips).toHaveLength(1);
    expect(clips[0]!.length).toBe((2 + 3 + 3) * VAD_WINDOW); // 2 lead-in + 3 speech + 3 silence
    expect(clips[0]![0]).toBeCloseTo(0.1);
  });
  it('drops a click shorter than the minimum', () => {
    const s = seg();
    const got = [0.9, 0, 0, 0, 0].map((p) => s.push(win(1), p));
    expect(got.every((c) => c === null)).toBe(true);
  });
  it('cuts a clip at the maximum length when the player does not stop', () => {
    const s = seg();
    let n = 0;
    for (let i = 0; i < 40; i++) if (s.push(win(1), 0.9)) n++;
    expect(n).toBe(2);
  });
});

// ---- A mock AudioWorklet: the real MicProcessor class runs inside it. ----
type Proc = { process(inputs: Float32Array[][]): boolean };
const registered = new Map<string, new (o: { processorOptions: unknown }) => Proc>();
const nodes: { proc: Proc }[] = [];

beforeAll(async () => {
  Object.assign(globalThis, {
    sampleRate: 48000,
    AudioWorkletProcessor: class {},
    registerProcessor: (name: string, ctor: new (o: { processorOptions: unknown }) => Proc) => registered.set(name, ctor),
    AudioWorkletNode: class {
      proc: Proc;
      constructor(_ctx: unknown, name: string, opts: { processorOptions: unknown }) {
        this.proc = new (registered.get(name)!)(opts);
        nodes.push(this);
      }
      disconnect() {}
    },
  });
  await import('../shell/audio/MicProcessor.worklet.js');
});
afterEach(() => (nodes.length = 0));

const fakeMic = () => {
  const stopped = vi.fn();
  const closed = vi.fn();
  return {
    stopped,
    closed,
    deps: {
      workletUrl: 'mic.js',
      getUserMedia: async () => ({ getTracks: () => [{ stop: stopped }] }) as unknown as MediaStream,
      createContext: () =>
        ({
          audioWorklet: { addModule: async () => {} },
          createMediaStreamSource: () => ({ connect: () => {} }),
          close: async () => closed(),
        }) as unknown as AudioContext,
    },
  };
};

// A worker made of the real pipeline and ring reader, with a stand-in VAD (loudness) and recogniser.
function fakeWorker(spoken: string, transcribed: Float32Array[] = []) {
  const deps: SttDeps = {
    speechProb: async (w) => (Math.max(...w.map(Math.abs)) > 0.1 ? 0.9 : 0.02),
    resetVad: () => {},
    transcribe: async (clip) => {
      transcribed.push(clip);
      return spoken;
    },
  };
  let timer: ReturnType<typeof setInterval> | undefined;
  const worker: SttWorkerLike & { pipe: SttPipeline } = {
    onmessage: null,
    pipe: undefined as never,
    postMessage(m: SttRequest) {
      if (m.type === 'ring') {
        const reader = new RingReader(m.ring);
        worker.pipe = new SttPipeline(deps, (r: SttResponse) => worker.onmessage?.({ data: r }));
        timer = setInterval(() => pump(reader, worker.pipe), 1);
      } else {
        clearInterval(timer);
        worker.pipe.stop();
      }
    },
    terminate: () => clearInterval(timer),
  };
  queueMicrotask(() => worker.onmessage?.({ data: { type: 'ready' } }));
  return worker;
}

// The mic: 128-sample quanta at 48 kHz, like a real AudioWorklet.
function speak(samples: Float32Array) {
  const { proc } = nodes[0]!;
  for (let i = 0; i + 128 <= samples.length; i += 128) proc.process([[samples.subarray(i, i + 128)]]);
}
const silence = (s: number) => new Float32Array(48000 * s);
const speech = (s: number) => tone(48000 * s, 0.4);
const until = async (f: () => boolean) => {
  for (let i = 0; i < 400 && !f(); i++) await new Promise((r) => setTimeout(r, 5));
};

describe('speech input through a mock AudioWorklet', () => {
  it('a scripted speech clip becomes a transcript that the parser matches, and the clip is dropped', async () => {
    const heard: string[] = [];
    const clips: Float32Array[] = [];
    const mic = fakeMic();
    const graph = generate(0);
    const typed = graph.gates[0]!.solution;
    const client = new SttClient(fakeWorker(typed, clips), mic.deps, (t) => heard.push(t));
    await client.enable();
    expect(client.enabled).toBe(true);
    speak(silence(1));
    speak(speech(1));
    speak(silence(1));
    await until(() => heard.length > 0);
    expect(heard).toEqual([typed]);
    expect(clips).toHaveLength(1);
    expect(clips[0]!.length).toBeGreaterThan(16000); // about a second of 16 kHz speech reached the recogniser
    client.dispose();
  });

  it('spoken input does the same to the game as typed input', async () => {
    const graph = generate(0);
    const save: SaveState = { seed: 0, unlockedFragments: [], shownFacts: [], contactStates: {}, currentBeat: 0, endingReached: null, createdAt: 'x', updatedAt: 'x' };
    const typedCore = new GameCore(graph, save);
    const spokenCore = new GameCore(graph, save);
    const typedResult = await typedCore.submitAsync(graph.gates[0]!.solution);
    const results: unknown[] = [];
    const client = new SttClient(fakeWorker(graph.gates[0]!.solution), fakeMic().deps, routeToCore(spokenCore, (_t, r) => results.push(r)));
    await client.enable();
    speak(speech(1));
    speak(silence(1));
    await until(() => results.length > 0);
    expect(results).toEqual([typedResult]);
    expect(spokenCore.state).toEqual(typedCore.state);
    client.dispose();
  });

  it('a clip with no speech produces no transcript', async () => {
    const heard: string[] = [];
    const clips: Float32Array[] = [];
    const client = new SttClient(fakeWorker('dial', clips), fakeMic().deps, (t) => heard.push(t));
    await client.enable();
    speak(silence(3));
    await new Promise((r) => setTimeout(r, 100));
    expect(heard).toEqual([]);
    expect(clips).toEqual([]);
    client.dispose();
  });

  it('disable() turns the mic off and drops a half-heard sentence', async () => {
    const heard: string[] = [];
    const mic = fakeMic();
    const client = new SttClient(fakeWorker('dial'), mic.deps, (t) => heard.push(t));
    await client.enable();
    speak(speech(1)); // speech starts, never ends
    await new Promise((r) => setTimeout(r, 50));
    client.disable();
    expect(mic.stopped).toHaveBeenCalled();
    expect(mic.closed).toHaveBeenCalled();
    expect(client.enabled).toBe(false);
    await new Promise((r) => setTimeout(r, 50));
    expect(heard).toEqual([]);
  });

  it('pause() drops what is heard (and a half-heard clip); resume() listens again', async () => {
    const heard: string[] = [];
    const client = new SttClient(fakeWorker('dial'), fakeMic().deps, (t) => heard.push(t));
    await client.enable();
    speak(speech(1)); // speech starts, never ends
    await new Promise((r) => setTimeout(r, 50));
    client.pause();
    speak(silence(1));
    await new Promise((r) => setTimeout(r, 100));
    expect(heard).toEqual([]); // the half-heard clip is gone
    expect(client.enabled).toBe(true); // the mic itself stays on
    // A transcript that reaches the client while paused is dropped, even if the worker sent it.
    (client as unknown as { worker: SttWorkerLike }).worker.onmessage!({ data: { type: 'transcript', text: 'late' } });
    expect(heard).toEqual([]);
    client.resume();
    speak(speech(1));
    speak(silence(1));
    await until(() => heard.length > 0);
    expect(heard).toEqual(['dial']);
    client.dispose();
  });

  it('enable() rejects and leaves nothing running when the player refuses the mic', async () => {
    const mic = fakeMic();
    mic.deps.getUserMedia = async () => Promise.reject(new Error('NotAllowedError'));
    const client = new SttClient(fakeWorker('dial'), mic.deps, () => {});
    await expect(client.enable()).rejects.toThrow('NotAllowedError');
    expect(client.enabled).toBe(false);
  });
});

describe('asset checks', () => {
  const body = new TextEncoder().encode('weights');
  const manifest = { models: [{ id: 'm', path: 'models/stt/m.onnx', sha256: '', sizeBytes: 7 }] };
  beforeAll(async () => {
    manifest.models[0]!.sha256 = await sha256Hex(body.buffer as ArrayBuffer);
  });
  const real = (async () => new Response(body)) as unknown as typeof fetch;
  const make = (f: typeof fetch) => createSttFetch(f, '/', 'http://localhost:5173/', manifest, verifySha256);

  it('passes a file whose hash matches, by relative or absolute URL', async () => {
    expect(await (await make(real)('/models/stt/m.onnx')).text()).toBe('weights');
    expect(await (await make(real)('http://localhost:5173/models/stt/m.onnx?x=1')).text()).toBe('weights');
  });
  it('rejects a file with the wrong bytes', async () => {
    await expect(make((async () => new Response('evil')) as unknown as typeof fetch)('/models/stt/m.onnx')).rejects.toThrow(/corruption/);
  });
  it('rejects a models/stt file the manifest does not list', async () => {
    await expect(make(real)('/models/stt/other.onnx')).rejects.toThrow(/not in manifest/);
  });
  it('points ONNX Runtime at the asset base, not a CDN', () => {
    const p = sttWasmPaths('https://assets.example/');
    expect(p.mjs.startsWith('https://assets.example/')).toBe(true);
    expect(p.wasm.startsWith('https://assets.example/')).toBe(true);
  });
});

// ---- 9.6: Double Metaphone, one-sound mishearings ----
// Case vocabulary: the handle words of generated cases and the words the player says to the game.
const VOCAB = ['torch', 'spectre', 'moxie', 'wick', 'shade', 'warden', 'vixen', 'lantern', 'nova', 'ember', 'voice', 'dial', 'relay', 'site', 'hello', 'archive'];
const index = buildPhoneticIndex(VOCAB);

// Letter rules the spelling decides (sh, ch, th, ph; soft c and g before e or i) are left out: a swap there changes the sound.
// Swaps that change one sound: voiced for unvoiced (b/p, d/t, g/k, v/f, z/s) and one vowel for another.
const PAIRS: Record<string, string> = { b: 'p', p: 'b', d: 't', t: 'd', g: 'k', k: 'g', v: 'f', f: 'v', z: 's', s: 'z' };
const VOWELS = 'aeiou';
// Not one-sound errors, so not tested (doubling c, g or x also changes the sound: "cc" is read "ks"): "ti" before a vowel is read "sh" in English ("tial" = "shial"), and x is two sounds.
const notOneSound = (w: string) => /ti[aeiou]/.test(w) || /xx/.test(w);
function mishear(word: string, at: number, how: 'voice' | 'vowel' | 'double', pick: number): string {
  const out = mishearRaw(word, at, how, pick);
  return notOneSound(out) ? word : out;
}
function mishearRaw(word: string, at: number, how: 'voice' | 'vowel' | 'double', pick: number): string {
  const i = at % word.length;
  const c = word[i]!;
  if (how === 'voice' && PAIRS[c] && word[i + 1] !== 'h' && word[i - 1] !== 'h') return word.slice(0, i) + PAIRS[c] + word.slice(i + 1);
  if (how === 'vowel' && i > 0 && VOWELS.includes(c) && !'cg'.includes(word[i - 1]!)) return word.slice(0, i) + VOWELS[pick % 5] + word.slice(i + 1);
  if (how === 'double' && i > 0 && !'cgx'.includes(c) && word[i - 1] !== c && word[i + 1] !== c && word.slice(i - 1, i + 1) !== 'ck') return word.slice(0, i) + c + word.slice(i);
  return word;
}

describe('phonetic matching of heard text', () => {
  it('every vocabulary word matches itself and no other word', () => {
    for (const w of VOCAB) expect(matchPhonetic(w, index)).toEqual([w]);
  });
  it('one-sound mishearings still match the word they came from, and never a different word', () => {
    fc.assert(
      fc.property(fc.constantFrom(...VOCAB), fc.nat(40), fc.constantFrom('voice', 'vowel', 'double'), fc.nat(4), (word, at, how, pick) => {
        const heard = mishear(word, at, how, pick);
        const hit = matchPhonetic(heard, index);
        expect(hit).toContain(word);
        expect(hit).toEqual([word]);
      }),
      { numRuns: 1000 },
    );
  });
  it('a different word never matches', () => {
    fc.assert(
      fc.property(fc.constantFrom(...VOCAB), fc.constantFrom(...VOCAB), (a, b) => {
        fc.pre(a !== b);
        expect(matchPhonetic(a, index)).not.toContain(b);
      }),
    );
  });
});
