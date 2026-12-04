/// <reference lib="webworker" />
// Cast worker: LFM2.5-350M on onnxruntime-web (WebGPU) with a hand-written generation loop.
// Pure logic lives in init.ts, generate.ts and protocol.ts (unit tested). This file is the
// browser-only glue and is exercised by the eval gate (task 7.7), not by CI.
import * as ort from 'onnxruntime-web/webgpu';
import { PreTrainedTokenizer } from '@huggingface/transformers';
import { cacheDtype, chooseShard, lastLogits, verifySha256, webgpuAvailable, type Manifest } from './init.js';
import { generateTokens } from './generate.js';
import { createHandler, type CastRequest, type CastResponse } from './protocol.js';
import { castWasmPaths } from './cast-assets.js';
import { classifyFact, encodeNoul, probTrue, type D1Run } from './d1.js';

// LFM2-350M layout: conv layers keep a small rolling state, attention layers keep K/V.
// shortcut: constants from the LFM2-350M config; read them from the model config if a second size ships.
const KV_HEADS = 8;
const HEAD_DIM = 64;
const HIDDEN = 1024;
const CONV_CACHE = 3;

type Cache = Record<string, ort.Tensor>;

const base = new URL(self.location.href).searchParams.get('base') ?? '/';

// Tokenizers sit next to the weights (models/lfm/, models/d1/), never on the Hugging Face hub,
// so they are fetched here and handed to the tokenizer class directly.
async function loadTokenizer(dir: string): Promise<PreTrainedTokenizer> {
  const get = async (f: string) => {
    const r = await fetch(`${base}${dir}/${f}`);
    if (!r.ok) throw new Error(`fetch failed (${r.status}): ${dir}/${f}`);
    return r.json();
  };
  return new PreTrainedTokenizer(await get('tokenizer.json'), await get('tokenizer_config.json'));
}

function post(res: CastResponse): void {
  self.postMessage(res);
}

// Reads a response body in chunks so the shell can show the download moving.
async function readCounted(r: Response, onBytes: (n: number) => void): Promise<ArrayBuffer> {
  if (!r.body) return r.arrayBuffer();
  const parts: Uint8Array[] = [];
  const reader = r.body.getReader();
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    parts.push(value);
    onBytes(value.length);
  }
  return new Blob(parts as BlobPart[]).arrayBuffer();
}

async function fetchVerified(url: string, sha256: string, name: string, onBytes?: (n: number) => void): Promise<ArrayBuffer> {
  const r = await fetch(url);
  if (!r.ok) throw new Error(`fetch failed (${r.status}): ${name}`);
  const buf = onBytes ? await readCounted(r, onBytes) : await r.arrayBuffer();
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

// d1 soft-parser rung (task 7.6): its own ONNX session, loaded on the first classify request
// and kept for the life of the worker. A failed load is not cached, so the next call retries.
// shortcut: q8 text-only model, no image or audio graphs; revisit if d1 is asked about media.
const QTYPE_NOUL = 2;
let d1Session: Promise<D1Run> | null = null;

async function loadD1(manifest: Manifest): Promise<D1Run> {
  const graph = manifest.models.find((m) => m.id === 'd1-omni-600m-q8-graph');
  const data = manifest.models.find((m) => m.id === 'd1-omni-600m-q8-data');
  if (!graph || !data) throw new Error('manifest has no d1 model');
  const graphBuf = await fetchVerified(`${base}${graph.path}`, graph.sha256, graph.id);
  const dataBuf = await fetchVerified(`${base}${data.path}`, data.sha256, data.id);
  // Tokenizer first: if it fails, no session exists yet to leak.
  const tokenizer = await loadTokenizer('models/d1');
  const session = await ort.InferenceSession.create(new Uint8Array(graphBuf), {
    executionProviders: ['webgpu'],
    externalData: [{ path: data.externalName ?? data.path, data: new Uint8Array(dataBuf) }],
  });
  const tok = {
    encode: (t: string) => Array.from(tokenizer.encode(t, { add_special_tokens: false }) as number[]),
    tokenId: (t: string) => {
      const [id] = tokenizer.convert_tokens_to_ids([t]) as number[];
      if (id === undefined || id === null) throw new Error(`d1 tokenizer has no ${t}`);
      return id;
    },
    bosId: 1, // d1-omni-600M config.json bos_token_id
  };
  const i64 = (v: number[], dims: number[]) => new ort.Tensor('int64', BigInt64Array.from(v, BigInt), dims);
  return async (state, instructions) => {
    const { ids, markers } = encodeNoul(tok, state, instructions);
    const out = await session.run({
      input_ids: i64(ids, [1, ids.length]),
      attention_mask: i64(ids.map(() => 1), [1, ids.length]),
      prefix_len: i64([0], [1]),
      marker_pos: i64(markers, [1, markers.length]),
      marker_mask: i64(markers.map(() => 1), [1, markers.length]),
      qtype: i64([QTYPE_NOUL], [1]),
    });
    return probTrue(out.logits.data as Float32Array);
  };
}

async function start(): Promise<void> {
  // First, before any fetch: no WebGPU means the weights cannot run, so do not download them.
  if (!(await webgpuAvailable(navigator.gpu))) throw new Error('no WebGPU adapter');
  const manifest = (await (await fetch(`${base}manifest.json`)).json()) as Manifest;
  // ONNX Runtime's wasm comes from the asset base (R2 in production), not dist/ (over the 25 MiB
  // Workers assets limit) and not a CDN. Both files are hash-checked first; ORT then loads the same
  // URLs, so the browser cache serves the bytes just checked.
  const ortPaths = castWasmPaths(base);
  for (const [id, url] of [['cast-ort-loader', ortPaths.mjs], ['cast-ort-wasm', ortPaths.wasm]] as const) {
    const entry = manifest.models.find((m) => m.id === id);
    if (!entry) throw new Error(`manifest has no ${id}`);
    await fetchVerified(url, entry.sha256, entry.id);
  }
  ort.env.wasm.wasmPaths = ortPaths;
  const shard = chooseShard(manifest, await hasShaderF16());
  // Both files are hashed before the session is created. The graph names its weights file,
  // so the weights go in as externalData under that name.
  const total = shard.graph.sizeBytes + shard.data.sizeBytes;
  let got = 0;
  const count = (n: number) => {
    got += n;
    if (total > 0) post({ type: 'progress', fraction: Math.min(0.99, got / total) });
  };
  const graph = await fetchVerified(`${base}${shard.graph.path}`, shard.graph.sha256, shard.graph.id, count);
  const weights = await fetchVerified(`${base}${shard.data.path}`, shard.data.sha256, shard.data.id, count);
  const session = await ort.InferenceSession.create(new Uint8Array(graph), {
    executionProviders: ['webgpu'],
    externalData: [{ path: shard.data.externalName ?? shard.data.path, data: new Uint8Array(weights) }],
  });
  const dtype = cacheDtype(shard.variant);
  const tokenizer = await loadTokenizer('models/lfm');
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
          // Some exports take num_logits_to_keep; only the last row is read, so ask for one.
          if (session.inputNames.includes('num_logits_to_keep')) feeds.num_logits_to_keep = new ort.Tensor('int64', BigInt64Array.of(1n), []);
          const out = await session.run(feeds);
          const next: Cache = {};
          for (const name of Object.keys(cache)) next[name] = out[presentName(name)];
          const logits = out.logits;
          const vocab = logits.dims[2];
          return { logits: lastLogits(logits.data as Float32Array | Uint16Array, vocab), cache: next };
        },
      }),
    classify: async (utterance: string, factKey: string, contract: Parameters<typeof classifyFact>[2]) => {
      d1Session ??= loadD1(manifest).catch((e: unknown) => {
        d1Session = null;
        throw e;
      });
      return classifyFact(utterance, factKey, contract, await d1Session);
    },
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
