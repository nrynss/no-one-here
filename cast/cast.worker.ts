/// <reference lib="webworker" />
// Cast worker: LFM2.5-350M on onnxruntime-web (WebGPU) with a hand-written generation loop.
// Pure logic lives in init.ts, generate.ts and protocol.ts (unit tested). This file is the
// browser-only glue and is exercised by the eval gate (task 7.7), not by CI.
import * as ort from 'onnxruntime-web/webgpu';
import { AutoTokenizer } from '@huggingface/transformers';
import { cacheDtype, chooseShard, lastLogits, verifySha256, type Manifest } from './init.js';
import { generateTokens } from './generate.js';
import { createHandler, type CastRequest, type CastResponse } from './protocol.js';

// LFM2-350M layout: conv layers keep a small rolling state, attention layers keep K/V.
// shortcut: constants from the LFM2-350M config; read them from the model config if a second size ships.
const KV_HEADS = 8;
const HEAD_DIM = 64;
const HIDDEN = 1024;
const CONV_CACHE = 3;

type Cache = Record<string, ort.Tensor>;

const base = new URL(self.location.href).searchParams.get('base') ?? '/';

function post(res: CastResponse): void {
  self.postMessage(res);
}

async function fetchVerified(url: string, sha256: string, name: string): Promise<ArrayBuffer> {
  const r = await fetch(url);
  if (!r.ok) throw new Error(`fetch failed (${r.status}): ${name}`);
  const buf = await r.arrayBuffer();
  await verifySha256(buf, sha256, name);
  return buf;
}

async function hasShaderF16(): Promise<boolean> {
  const adapter = await navigator.gpu?.requestAdapter();
  return adapter?.features.has('shader-f16') ?? false;
}

function initialCache(session: ort.InferenceSession, dtype: 'float16' | 'float32'): Cache {
  const cache: Cache = {};
  const make = (dims: number[]) => {
    const n = dims.reduce((a, b) => a * b, 1);
    return dtype === 'float16'
      ? new ort.Tensor('float16', new Uint16Array(n), dims)
      : new ort.Tensor('float32', new Float32Array(n), dims);
  };
  for (const name of session.inputNames) {
    if (name.startsWith('past_conv')) cache[name] = make([1, HIDDEN, CONV_CACHE]);
    else if (name.startsWith('past_key_values')) cache[name] = make([1, KV_HEADS, 0, HEAD_DIM]);
  }
  return cache;
}

// past_conv.N -> present_conv.N ; past_key_values.N.key -> present.N.key
const presentName = (past: string) =>
  past.startsWith('past_conv') ? past.replace('past_conv', 'present_conv') : past.replace('past_key_values', 'present');

async function start(): Promise<void> {
  const manifest = (await (await fetch(`${base}manifest.json`)).json()) as Manifest;
  const shard = chooseShard(manifest, await hasShaderF16());
  // Both files are hashed before the session is created. The graph names its weights file,
  // so the weights go in as externalData under that name.
  const graph = await fetchVerified(`${base}${shard.graph.path}`, shard.graph.sha256, shard.graph.id);
  const weights = await fetchVerified(`${base}${shard.data.path}`, shard.data.sha256, shard.data.id);
  const session = await ort.InferenceSession.create(new Uint8Array(graph), {
    executionProviders: ['webgpu'],
    externalData: [{ path: shard.data.externalName ?? shard.data.path, data: new Uint8Array(weights) }],
  });
  const dtype = cacheDtype(shard.variant);
  const tokenizer = await AutoTokenizer.from_pretrained(base);
  const eos = tokenizer.encode('<|im_end|>', { add_special_tokens: false });
  const eosIds = new Set<number>(eos.length === 1 ? eos : []);
  if (tokenizer.eos_token_id !== undefined) eosIds.add(tokenizer.eos_token_id as number);

  const deps = {
    generate: (opts: Parameters<typeof generateTokens>[0], denylist: string[], isCancelled: () => boolean) =>
      generateTokens<Cache>(opts, {
        encode: (t) => tokenizer.encode(t, { add_special_tokens: false }),
        decode: (id) => tokenizer.decode([id]),
        eosIds,
        denylist,
        isCancelled,
        initialCache: () => initialCache(session, dtype),
        step: async (ids, cache, past) => {
          const total = past + ids.length;
          const feeds: Record<string, ort.Tensor> = {
            ...cache,
            input_ids: new ort.Tensor('int64', BigInt64Array.from(ids, BigInt), [1, ids.length]),
            attention_mask: new ort.Tensor('int64', new BigInt64Array(total).fill(1n), [1, total]),
          };
          const out = await session.run(feeds);
          const next: Cache = {};
          for (const name of Object.keys(cache)) next[name] = out[presentName(name)];
          const logits = out.logits;
          const vocab = logits.dims[2];
          return { logits: lastLogits(logits.data as Float32Array | Uint16Array, vocab), cache: next };
        },
      }),
    dispose: () => {
      void session.release();
      self.close();
    },
  };

  const handle = createHandler(deps, post);
  self.onmessage = (e: MessageEvent<CastRequest>) => void handle(e.data);
  post({ type: 'ready' });
}

start().catch((e: unknown) => post({ type: 'error', id: '', message: e instanceof Error ? e.message : String(e) }));
