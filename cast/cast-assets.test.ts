import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { CAST_ORT_DIR, CAST_ORT_FILES, castWasmPaths } from './cast-assets.js';
import type { Manifest } from './init.js';

const manifest = JSON.parse(readFileSync('public/manifest.json', 'utf8')) as Manifest;
const paths = new Set(manifest.models.map((m) => m.path));

describe('cast assets', () => {
  it('builds ORT paths under the asset base', () => {
    expect(castWasmPaths('/')).toEqual({
      mjs: '/models/cast/ort/ort-wasm-simd-threaded.asyncify.mjs',
      wasm: '/models/cast/ort/ort-wasm-simd-threaded.asyncify.wasm',
    });
  });

  it('lists the ORT files in the manifest, so upload-r2 and check-hashes cover them', () => {
    for (const f of Object.values(CAST_ORT_FILES)) expect(paths.has(`${CAST_ORT_DIR}${f}`)).toBe(true);
  });

  it('lists every tokenizer file cast.worker.ts fetches', () => {
    for (const dir of ['lfm', 'd1']) {
      for (const f of ['tokenizer.json', 'tokenizer_config.json']) expect(paths.has(`models/${dir}/${f}`)).toBe(true);
    }
  });
});
