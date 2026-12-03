// Pre-rendered audio for the fixed contact lines (interruptions, nudges, reveal). A line found in the pack
// is played from its file and no Kokoro inference runs. The pack holds the raw Kokoro output (24 kHz mono),
// not the telephone sound: the game's own TelephoneFilter shapes it on playback, exactly as for live speech.
// Files are 8-bit mu-law (24 KB/s), listed in public/audio-pack.json and served from models/audio-pack/.
import { sha256Hex, verifySha256, type ManifestModel } from './init.js';

export const PACK_SAMPLE_RATE = 24000;
export const PACK_MANIFEST = 'audio-pack.json';
/** Each case has its own pack manifest: Wakefield's is public/audio-pack.json, the Night Desk's public/audio-pack-night-desk.json. */
export const packManifestFor = (caseId?: string): string => (caseId === 'night-desk' ? 'audio-pack-night-desk.json' : PACK_MANIFEST);

export interface PackEntry extends ManifestModel {
  role: string;
  voiceId: string;
  text: string;
}
export interface PackManifest {
  format: 'ulaw8';
  sampleRate: typeof PACK_SAMPLE_RATE;
  models: PackEntry[];
}

/** Stable id of one line in one voice. The manifest id, and the file name under models/audio-pack/. */
export async function lineKey(voiceId: string, text: string): Promise<string> {
  const h = await sha256Hex(new TextEncoder().encode(`${voiceId}\n${text}`).buffer as ArrayBuffer);
  return h.slice(0, 16);
}

const BIAS = 0x84;
const CLIP = 32635;

export function ulawEncode(pcm: Float32Array): Uint8Array {
  const out = new Uint8Array(pcm.length);
  for (let i = 0; i < pcm.length; i++) {
    let s = Math.round(Math.max(-1, Math.min(1, pcm[i]!)) * 32767);
    const sign = s < 0 ? 0x80 : 0;
    if (s < 0) s = -s;
    s = Math.min(s, CLIP) + BIAS;
    let exp = 7;
    for (let mask = 0x4000; (s & mask) === 0 && exp > 0; exp--, mask >>= 1);
    out[i] = ~(sign | (exp << 4) | ((s >> (exp + 3)) & 0x0f)) & 0xff;
  }
  return out;
}

const ULAW = Float32Array.from({ length: 256 }, (_v, i) => {
  const u = ~i & 0xff;
  const t = (((u & 0x0f) << 3) + BIAS) << ((u & 0x70) >> 4);
  return ((u & 0x80 ? BIAS - t : t - BIAS) / 32768);
});

export function ulawDecode(bytes: Uint8Array): Float32Array {
  const out = new Float32Array(bytes.length);
  for (let i = 0; i < bytes.length; i++) out[i] = ULAW[bytes[i]!]!;
  return out;
}

/** Longest wait for the manifest or one file. Well under the 75 s speech cap; past it live speech takes over. */
export const PACK_FETCH_MS = 4000;

/** Runs `fn` with an abort signal; rejects when it has not finished in `ms`, even if `fn` ignores the signal. */
function within<T>(ms: number, fn: (signal: AbortSignal) => Promise<T>): Promise<T> {
  const ctl = new AbortController();
  let timer!: ReturnType<typeof setTimeout>;
  const expiry = new Promise<never>((_r, rej) => {
    timer = setTimeout(() => {
      ctl.abort();
      rej(new Error('audio pack fetch timed out'));
    }, ms);
  });
  return Promise.race([fn(ctl.signal), expiry]).finally(() => clearTimeout(timer));
}

/**
 * Looks lines up in the pack. get() resolves to null on a miss and on any failure (no manifest, a failed
 * fetch, a hash mismatch), so the caller always has live speech to fall back to. Decoded lines stay in memory.
 */
export class AudioPack {
  private manifest?: Promise<Map<string, PackEntry>>;
  private readonly decoded = new Map<string, Float32Array>();

  constructor(
    private readonly fetchFn: typeof fetch,
    private readonly base = '/',
    private readonly timeoutMs = PACK_FETCH_MS,
    private readonly manifestName = PACK_MANIFEST,
  ) {}

  private entries(): Promise<Map<string, PackEntry>> {
    return (this.manifest ??= (async () => {
      try {
        const m = await within(this.timeoutMs, async (signal) => {
          const res = await this.fetchFn(`${this.base}${this.manifestName}`, { signal });
          return res.ok ? ((await res.json()) as PackManifest) : null;
        });
        return new Map((m?.models ?? []).map((e) => [e.id, e]));
      } catch {
        return new Map();
      }
    })());
  }

  async get(voiceId: string, text: string): Promise<Float32Array | null> {
    try {
      const key = await lineKey(voiceId, text);
      const hit = this.decoded.get(key);
      if (hit) return hit;
      const entry = (await this.entries()).get(key);
      if (!entry) return null;
      const buf = await within(this.timeoutMs, async (signal) => {
        const res = await this.fetchFn(`${this.base}${entry.path}`, { signal });
        return res.ok ? res.arrayBuffer() : null;
      });
      if (!buf) return null;
      await verifySha256(buf, entry.sha256, entry.id);
      const pcm = ulawDecode(new Uint8Array(buf));
      this.decoded.set(key, pcm);
      return pcm;
    } catch {
      return null;
    }
  }
}
