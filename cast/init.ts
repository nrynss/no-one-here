export interface ManifestModel {
  id: string;
  path: string;
  sha256: string;
  sizeBytes: number;
  variant?: string;
  kind?: 'graph' | 'data'; // LFM shards ship as a graph (.onnx) plus external weights (.onnx_data)
  externalName?: string; // file name the graph uses to refer to its weights
  condition?: string;
}
// True when the browser has WebGPU and gives an adapter. The cast worker asks before it downloads
// 255 MB of weights it could not run. A throwing or null requestAdapter counts as no.
export async function webgpuAvailable(gpu: { requestAdapter(): Promise<unknown> } | undefined): Promise<boolean> {
  try {
    return !!(await gpu?.requestAdapter());
  } catch {
    return false;
  }
}

export interface Manifest {
  models: ManifestModel[];
}

export interface Shard {
  variant: string;
  graph: ManifestModel;
  data: ManifestModel;
}

// Chooses the LFM shard: the shader-f16 one when supported, else the plain q4 one.
export function chooseShard(manifest: Manifest, hasShaderF16: boolean): Shard {
  const lfm = manifest.models.filter((m) => m.id.startsWith('lfm'));
  const wanted = hasShaderF16 && lfm.some((m) => m.condition === 'shader-f16');
  const pick = lfm.filter((m) => (wanted ? m.condition === 'shader-f16' : !m.condition));
  const graph = pick.find((m) => m.kind === 'graph');
  const data = pick.find((m) => m.kind === 'data');
  if (!graph || !data || !graph.variant) throw new Error('manifest has no usable LFM shard');
  return { variant: graph.variant, graph, data };
}

// KV and conv cache dtype follows the shard: the q4f16 export takes float16 caches.
export function cacheDtype(variant: string): 'float16' | 'float32' {
  return variant.includes('f16') || variant === 'fp16' ? 'float16' : 'float32';
}

// IEEE half (as a uint16) to float.
export function halfToFloat(h: number): number {
  const s = h & 0x8000 ? -1 : 1;
  const e = (h >> 10) & 0x1f;
  const f = h & 0x3ff;
  if (e === 0) return s * 2 ** -14 * (f / 1024);
  if (e === 31) return f ? NaN : s * Infinity;
  return s * 2 ** (e - 15) * (1 + f / 1024);
}

// Last row of a logits buffer as float32, whether the model gave float32 or float16 (Uint16Array).
export function lastLogits(data: Float32Array | Uint16Array, vocab: number): Float32Array {
  const row = data.subarray(data.length - vocab);
  return row instanceof Uint16Array ? Float32Array.from(row, halfToFloat) : row;
}

export async function sha256Hex(buf: ArrayBuffer): Promise<string> {
  const d = new Uint8Array(await crypto.subtle.digest('SHA-256', buf));
  return Array.from(d, (b) => b.toString(16).padStart(2, '0')).join('');
}

// Throws on mismatch. "TBD" (weights not yet mirrored) always fails: unverified weights never load.
export async function verifySha256(buf: ArrayBuffer, expected: string, name: string): Promise<void> {
  if ((await sha256Hex(buf)) !== expected.toLowerCase()) {
    throw new Error(`file corruption detected: ${name}`);
  }
}
