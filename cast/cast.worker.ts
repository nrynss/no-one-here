/// <reference lib="webworker" />
// Cast worker: LFM2.5-350M on onnxruntime-web (WebGPU) with a hand-written generation loop.
// Pure logic lives in init.ts, generate.ts and protocol.ts (unit tested). This file is the
// browser-only glue and is exercised by the eval gate (task 7.7), not by CI.
import * as ort from 'onnxruntime-web/webgpu';
import { AutoTokenizer } from '@huggingface/transformers';
import { chooseShard, verifySha256, type Manifest } from './init.js';
import { generateTokens } from './generate.js';
import { handleRequest, type CastRequest, type CastResponse } from './protocol.js';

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

function initialCache(session: ort.InferenceSession): Cache {
  const cache: Cache = {};
  for (const name of session.inputNames) {
    if (name.startsWith('past_conv')) {
      cache[name] = new ort.Tensor('float32', new Float32Array(HIDDEN * CONV_CACHE), [1, HIDDEN, CONV_CACHE]);
    } else if (name.startsWith('past_key_values')) {
      cache[name] = new ort.Tensor('float32', new Float32Array(0), [1, KV_HEADS, 0, HEAD_DIM]);
    }
  }
  return cache;
}

// past_conv.N -> present_conv.N ; past_key_values.N.key -> present.N.key
const presentName = (past: string) =>
  past.startsWith('past_conv') ? past.replace('past_conv', 'present_conv') : past.replace('past_key_values', 'present');

async function start(): Promise<void> {
  const manifest = (await (await fetch(`${base}manifest.json`)).json()) as Manifest;
  const shard = chooseShard(manifest, await hasShaderF16());
  const model = await fetchVerified(`${base}${shard.path}`, shard.sha256, shard.id);
  const session = await ort.InferenceSession.create(model, { executionProviders: ['webgpu'] });
  const tokenizer = await AutoTokenizer.from_pretrained(base);
  const eos = tokenizer.encode('<|im_end|>', { add_special_tokens: false });
  const eosIds = new Set<number>(eos.length === 1 ? eos : []);
  if (tokenizer.eos_token_id !== undefined) eosIds.add(tokenizer.eos_token_id as number);

  const deps = {
    generate: (opts: Parameters<typeof generateTokens>[0], denylist: string[]) =>
      generateTokens<Cache>(opts, {
        encode: (t) => tokenizer.encode(t, { add_special_tokens: false }),
        decode: (id) => tokenizer.decode([id]),
        eosIds,
        denylist,
        initialCache: () => initialCache(session),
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
          const data = logits.data as Float32Array;
          return { logits: data.subarray(data.length - vocab), cache: next };
        },
      }),
    dispose: () => {
      void session.release();
      self.close();
    },
  };

  self.onmessage = (e: MessageEvent<CastRequest>) => void handleRequest(e.data, deps, post);
  post({ type: 'ready' });
}

start().catch((e: unknown) => post({ type: 'error', id: '', message: e instanceof Error ? e.message : String(e) }));
