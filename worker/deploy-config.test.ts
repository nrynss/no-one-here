// @vitest-environment node
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

describe('deploy config (15b)', () => {
  it('public/_headers sends COOP and COEP on every path', () => {
    const t = readFileSync('public/_headers', 'utf8');
    expect(t).toMatch(/^\/\*\s*$/m);
    expect(t).toMatch(/Cross-Origin-Opener-Policy: same-origin/);
    expect(t).toMatch(/Cross-Origin-Embedder-Policy: require-corp/);
  });
  it('wrangler.toml runs the Worker first for the routes assets would otherwise shadow', () => {
    const t = readFileSync('wrangler.toml', 'utf8');
    const m = /run_worker_first\s*=\s*\[([^\]]*)\]/.exec(t);
    expect(m, 'run_worker_first missing').not.toBeNull();
    const routes = [...m![1]!.matchAll(/"([^"]+)"/g)].map((x) => x[1]);
    expect(routes).toEqual(['/auth/*', '/save', '/models/*']);
  });
});
