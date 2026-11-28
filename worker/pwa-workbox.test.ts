// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { existsSync, readFileSync } from 'node:fs';
import { workbox } from './pwa-workbox.js';

const denied = (p: string) => workbox.navigateFallbackDenylist.some((r) => r.test(p));

describe('service worker leaves Worker routes alone', () => {
  it('denies every Worker route', () => {
    for (const p of ['/auth/verify', '/auth', '/save', '/models/x.onnx', '/artefacts/a.html']) expect(denied(p), p).toBe(true);
  });
  it('still falls back to the SPA for app paths', () => {
    for (const p of ['/', '/inbox', '/authors', '/saved', '/modelsx']) expect(denied(p), p).toBe(false);
  });
  it('vite.config.ts uses this config', () => {
    const src = readFileSync(new URL('../vite.config.ts', import.meta.url), 'utf8');
    expect(src).toMatch(/pwa-workbox/);
    expect(src).toMatch(/^\s*workbox,$/m);
  });
  it('built sw.js carries the denylist (when a build exists)', () => {
    const f = new URL('../dist/sw.js', import.meta.url);
    if (!existsSync(f)) return;
    expect(readFileSync(f, 'utf8')).toContain('denylist');
  });
});
