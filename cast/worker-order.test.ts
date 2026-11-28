// @vitest-environment node
import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';

// cast.worker.ts runs on import and needs WebGPU, so it cannot be loaded here. This pins the one
// ordering that matters: loadD1 loads its tokenizer before creating the ONNX session, so a tokenizer
// failure cannot leave a session behind.
it('loadD1 loads the tokenizer before creating the session', () => {
  const src = readFileSync(new URL('./cast.worker.ts', import.meta.url), 'utf8');
  const body = src.slice(src.indexOf('async function loadD1'));
  const tok = body.indexOf("loadTokenizer('models/d1')");
  const create = body.indexOf('InferenceSession.create');
  expect(tok).toBeGreaterThan(-1);
  expect(tok).toBeLessThan(create);
});
