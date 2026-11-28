import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';

// Vite compiles a worker only when `new URL(...)` sits inside `new Worker(...)`. Through a helper it
// ships the raw .ts file, which a browser cannot run (found in the PR #19 review).
it('R2: all three workers are created inline so Vite bundles them', () => {
  const src = readFileSync('shell/app/engines.ts', 'utf8');
  for (const w of ['cast', 'tts', 'stt']) {
    expect(src).toMatch(new RegExp(`new Worker\\(\\s*new URL\\('\\.\\./\\.\\./cast/${w}\\.worker\\.ts', import\\.meta\\.url\\)`));
  }
  expect(src).not.toMatch(/\bmk\(/);
});
