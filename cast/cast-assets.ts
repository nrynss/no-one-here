// Where the cast worker's ONNX Runtime files live under the asset base (R2 in production).
// They are not in dist/: the wasm is over the 25 MiB Workers assets limit. Both are listed in
// public/manifest.json with their SHA-256.
export const CAST_ORT_DIR = 'models/cast/ort/';
export const CAST_ORT_FILES = { mjs: 'ort-wasm-simd-threaded.asyncify.mjs', wasm: 'ort-wasm-simd-threaded.asyncify.wasm' } as const;

// ORT paths for onnxruntime-web: our origin, never the jsDelivr default.
export function castWasmPaths(base: string): { mjs: string; wasm: string } {
  return { mjs: `${base}${CAST_ORT_DIR}${CAST_ORT_FILES.mjs}`, wasm: `${base}${CAST_ORT_DIR}${CAST_ORT_FILES.wasm}` };
}
