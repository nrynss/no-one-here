// Where the speech models and their ONNX Runtime files live under the asset base (R2 in production).
// Every path is listed in public/manifest.json with its SHA-256.
export const STT_MODELS_DIR = 'models/stt/'; // Transformers.js reads <dir>silero-vad/ and <dir>moonshine-tiny/
export const STT_ORT_DIR = 'models/stt/ort/';
export const STT_ORT_FILES = { mjs: 'ort-wasm-simd-threaded.jsep.mjs', wasm: 'ort-wasm-simd-threaded.jsep.wasm' } as const;

// ORT paths for Transformers.js: our origin, never the jsDelivr default.
export function sttWasmPaths(base: string): { mjs: string; wasm: string } {
  return { mjs: `${base}${STT_ORT_DIR}${STT_ORT_FILES.mjs}`, wasm: `${base}${STT_ORT_DIR}${STT_ORT_FILES.wasm}` };
}

// A fetch that checks every file against its manifest SHA-256 before handing it on. A mismatch rejects,
// and so does a file under models/stt/ that the manifest does not list: unverified weights never load.
// URLs are compared after resolving against `origin`, so relative and absolute forms both match.
export function createSttFetch(
  realFetch: typeof fetch,
  base: string,
  origin: string,
  manifest: { models: { id: string; path: string; sha256: string }[] },
  verify: (buf: ArrayBuffer, sha256: string, id: string) => Promise<void>,
): typeof fetch {
  const abs = (u: string) => new URL(u, origin).href;
  const byUrl = new Map(manifest.models.map((m) => [abs(`${base}${m.path}`), m]));
  const sttRoot = abs(`${base}${STT_MODELS_DIR}`);
  return async (input, init) => {
    const url = abs(input instanceof Request ? input.url : String(input)).split('?')[0]!;
    const entry = byUrl.get(url);
    if (!entry && url.startsWith(sttRoot)) throw new Error(`not in manifest: ${url}`);
    const res = await realFetch(input, init);
    if (!entry || !res.ok) return res;
    const buf = await res.arrayBuffer();
    await verify(buf, entry.sha256, entry.id);
    return new Response(buf, { status: res.status, headers: res.headers });
  };
}
