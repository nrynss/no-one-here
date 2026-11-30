import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import { AudioPack, lineKey, PACK_SAMPLE_RATE, ulawDecode, ulawEncode, type PackManifest } from './audio-pack.js';
import { TtsClient, type TtsWorkerLike } from './tts-client.js';
import type { TtsRequest, TtsResponse } from './tts-protocol.js';
import { fixedLines } from '../shell/app/audio-lines.js';
import nudges from '../core/case/seeds/wakefield/nudges.json' with { type: 'json' };
import { voiceForRole } from '../core/case/seeds/wakefield/cards.js';
import { r2KeyFor } from '../worker/index.js';

const sha = (b: Uint8Array) => createHash('sha256').update(b).digest('hex');
const tone = Float32Array.from({ length: 480 }, (_v, i) => 0.5 * Math.sin(i / 5));

// A tiny served pack: one line, "wait." in am_onyx.
async function served(opts: { corrupt?: boolean; noManifest?: boolean; failFile?: boolean } = {}) {
  const bytes = ulawEncode(tone);
  const key = await lineKey('am_onyx', 'wait.');
  const manifest: PackManifest = {
    format: 'ulaw8',
    sampleRate: PACK_SAMPLE_RATE,
    models: [{ id: key, path: `models/audio-pack/${key}.ulaw`, sha256: opts.corrupt ? 'f'.repeat(64) : sha(bytes), sizeBytes: bytes.length, role: 'watcher', voiceId: 'am_onyx', text: 'wait.' }],
  };
  const urls: string[] = [];
  const fetchFn = (async (u: RequestInfo | URL) => {
    const url = String(u);
    urls.push(url);
    if (url.endsWith('audio-pack.json')) return opts.noManifest ? new Response('nope', { status: 404 }) : Response.json(manifest);
    if (opts.failFile) throw new Error('network down');
    return new Response(bytes as BodyInit);
  }) as typeof fetch;
  return { fetchFn, urls, bytes };
}

describe('mu-law', () => {
  it('round trips close to the original, at one byte per sample', () => {
    const bytes = ulawEncode(tone);
    expect(bytes.length).toBe(tone.length);
    const back = ulawDecode(bytes);
    let worst = 0;
    tone.forEach((v, i) => (worst = Math.max(worst, Math.abs(v - back[i]!))));
    expect(worst).toBeLessThan(0.02);
  });
});

describe('AudioPack', () => {
  it('hit: returns the decoded line, and a repeat comes from memory', async () => {
    const { fetchFn, urls } = await served();
    const pack = new AudioPack(fetchFn);
    const a = await pack.get('am_onyx', 'wait.');
    expect(a?.length).toBe(tone.length);
    expect(await pack.get('am_onyx', 'wait.')).toBe(a);
    expect(urls.filter((u) => u.endsWith('.ulaw'))).toHaveLength(1);
  });
  it('miss: another text or another voice is null and fetches no file', async () => {
    const { fetchFn, urls } = await served();
    const pack = new AudioPack(fetchFn);
    expect(await pack.get('am_onyx', 'wait')).toBeNull();
    expect(await pack.get('af_sky', 'wait.')).toBeNull();
    expect(urls.some((u) => u.endsWith('.ulaw'))).toBe(false);
  });
  it('is null on a hash mismatch, a failed file fetch and a missing manifest', async () => {
    expect(await new AudioPack((await served({ corrupt: true })).fetchFn).get('am_onyx', 'wait.')).toBeNull();
    expect(await new AudioPack((await served({ failFile: true })).fetchFn).get('am_onyx', 'wait.')).toBeNull();
    expect(await new AudioPack((await served({ noManifest: true })).fetchFn).get('am_onyx', 'wait.')).toBeNull();
  });
});

describe('AudioPack deadline', () => {
  const never = (() => new Promise<Response>(() => {})) as typeof fetch;
  it('a manifest fetch that never answers gives null at the deadline', async () => {
    expect(await new AudioPack(never, '/', 50).get('am_onyx', 'wait.')).toBeNull();
  });
  it('a file that never answers (manifest fine) gives null', async () => {
    const { fetchFn } = await served();
    const slowFile = ((u: RequestInfo | URL, i?: RequestInit) => (String(u).endsWith('.ulaw') ? never(u, i) : fetchFn(u, i))) as typeof fetch;
    expect(await new AudioPack(slowFile, '/', 50).get('am_onyx', 'wait.')).toBeNull();
  });
  it('the line is then spoken live', async () => {
    const sent: TtsRequest[] = [];
    const worker: TtsWorkerLike = { postMessage: (m) => sent.push(m), onmessage: null, terminate() {} };
    const client = new TtsClient(worker, { process: () => ({}) as never, play: async () => 0 }, new AudioPack(never, '/', 50));
    worker.onmessage!({ data: { type: 'ready' } });
    void client.speakLine('am_onyx', 'wait.');
    await vi.waitFor(() => expect(sent.map((m) => m.type)).toEqual(['speak', 'text', 'end']));
  });
});

describe('TtsClient.speakLine', () => {
  function setup(pack?: { get: (v: string, t: string) => Promise<Float32Array | null> }) {
    const sent: TtsRequest[] = [];
    const worker: TtsWorkerLike = { postMessage: (m) => sent.push(m), onmessage: null, terminate() {} };
    const played: number[] = [];
    const clock = { t: 10 };
    const line = {
      process: (pcm: Float32Array) => (played.push(pcm.length), { duration: 2 }) as never,
      play: async () => 12,
      get now() { return clock.t; },
    };
    const client = new TtsClient(worker, line, pack);
    const reply = (m: TtsResponse) => worker.onmessage!({ data: m });
    return { sent, client, reply, played };
  }

  it('hit: plays the pack audio and never touches the synthesiser, not even to wait for it', async () => {
    vi.useFakeTimers();
    try {
      const { sent, client, played } = setup({ get: async () => tone }); // the worker never says ready
      let ended = false;
      const p = client.speakLine('am_onyx', 'wait.').then(() => (ended = true));
      await vi.advanceTimersByTimeAsync(1900);
      expect(played).toEqual([tone.length]);
      expect(sent).toEqual([]);
      expect(ended).toBe(false); // the lock holds until the sound has played out
      await vi.advanceTimersByTimeAsync(200);
      await p;
      expect(ended).toBe(true);
    } finally {
      vi.useRealTimers();
    }
  });
  it.each([
    ['miss', async () => null],
    ['pack failure', async (): Promise<Float32Array | null> => { throw new Error('boom'); }],
  ])('%s: speaks the text live, and ends when the worker is done', async (_n, get) => {
    const { sent, client, reply } = setup({ get });
    reply({ type: 'ready' });
    const p = client.speakLine('am_onyx', 'wait.');
    await new Promise((r) => setTimeout(r, 0));
    expect(sent).toEqual([{ type: 'speak', id: '0', voiceId: 'am_onyx' }, { type: 'text', id: '0', text: 'wait.' }, { type: 'end', id: '0' }]);
    reply({ type: 'done', id: '0' });
    await p;
  });
  it('after dispose() it neither plays nor speaks, so no new audio line is built', async () => {
    let release!: (p: Float32Array) => void;
    const { sent, client, played } = setup({ get: () => new Promise((r) => (release = r)) });
    const p = client.speakLine('am_onyx', 'wait.');
    client.dispose();
    release(tone);
    await p;
    expect(played).toEqual([]);
    expect(sent).toEqual([]);
  });
  it('without a pack it speaks live', async () => {
    const { sent, client, reply } = setup();
    reply({ type: 'ready' });
    const p = client.speakLine('am_onyx', 'wait.');
    await new Promise((r) => setTimeout(r, 0));
    expect(sent.map((m) => m.type)).toEqual(['speak', 'text', 'end']);
    reply({ type: 'done', id: '0' });
    await p;
  });
});

describe('the committed pack', () => {
  const manifest = JSON.parse(readFileSync('public/audio-pack.json', 'utf8')) as PackManifest;
  const longNight = readFileSync('core/case/seeds/wakefield/endings/long-night.txt', 'utf8').trim().replace(/\s*\n+\s*/g, ' ');

  it('holds every fixed line of case 0 (run pnpm audio-pack when a line changes)', async () => {
    const ids = new Set(manifest.models.map((m) => m.id));
    const missing: string[] = [];
    for (const l of fixedLines(longNight)) if (!ids.has(await lineKey(l.voiceId, l.text))) missing.push(l.text);
    expect(missing).toEqual([]);
    expect(manifest.models.length).toBe(fixedLines(longNight).length);
  });
  it('lists every guided-path contact line, in the voice of the role that says it', () => {
    const lines = fixedLines(longNight);
    const has = (role: string, text: string): boolean => lines.some((l) => l.voiceId === voiceForRole(role) && l.text === text);
    for (const group of [nudges.ack, nudges.partial, nudges.floor, nudges.ask]) {
      for (const [role, t] of Object.entries(group)) expect(has(role, t), `${role}: ${t}`).toBe(true);
    }
    for (const [role, m] of Object.entries(nudges.partialIn)) for (const t of Object.values(m)) expect(has(role, t), `${role}: ${t}`).toBe(true);
    expect(has('ally', nudges.beat1.identity)).toBe(true);
  });
  it('stays small and every file sits where the Worker serves R2', () => {
    expect(manifest.models.reduce((n, m) => n + m.sizeBytes, 0)).toBeLessThan(8 * 1024 * 1024);
    for (const m of manifest.models) expect(r2KeyFor('/' + m.path)).toBe(m.path);
  });
});
