import { verifySha256, type Manifest } from './init.js';

// Where the Kokoro ONNX Runtime files live under the asset base. They must be the ones from the
// @huggingface/transformers version kokoro-js bundles (3.8.1 for kokoro-js 1.2.1); update both on upgrade.
export const KOKORO_ORT_DIR = 'models/kokoro/ort/';
export const KOKORO_ORT_FILES = ['ort-wasm-simd-threaded.jsep.mjs', 'ort-wasm-simd-threaded.jsep.wasm'] as const;

const HF_VOICES = 'https://huggingface.co/onnx-community/Kokoro-82M-v1.0-ONNX/resolve/main/voices/';

// kokoro-js and transformers.js fetch from Hugging Face: voices from a fixed URL, the model files from
// https://huggingface.co/<model id>/resolve/main/<file>. The worker loads model id "kokoro", so both
// forms are sent to the asset base instead. (kokoro-js bundles its own transformers.js copy, so the
// env settings of ours would not reach it; mapping the URL does.)
const HF_MODEL = 'https://huggingface.co/kokoro/resolve/main/';

export function mapKokoroUrl(url: string, base: string): string {
  if (url.startsWith(HF_VOICES)) return `${base}models/kokoro/voices/${url.slice(HF_VOICES.length)}`;
  if (url.startsWith(HF_MODEL)) return `${base}models/kokoro/${url.slice(HF_MODEL.length)}`;
  return url;
}

// A fetch that redirects kokoro-js's voice URLs to the asset base and checks every file that is in the
// manifest against its SHA-256 before handing it on. A mismatch rejects: unverified weights never load.
export function createVerifiedFetch(realFetch: typeof fetch, base: string, manifest: Manifest): typeof fetch {
  const byUrl = new Map(manifest.models.map((m) => [`${base}${m.path}`, m]));
  return async (input, init) => {
    const raw = input instanceof Request ? input.url : String(input);
    const url = mapKokoroUrl(raw, base);
    const res = await realFetch(url, init);
    const entry = byUrl.get(url.split('?')[0]!);
    if (!entry || !res.ok) return res;
    const buf = await res.arrayBuffer();
    await verifySha256(buf, entry.sha256, entry.id);
    return new Response(buf, { status: res.status, headers: res.headers });
  };
}
