import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { checkFiles, checkFormat } from './check-hashes';
import type { Manifest } from '../cast/init';

const hex = (c: string) => c.repeat(64);
const manifest: Manifest = {
  models: [
    { id: 'a', path: 'models/a.onnx', sha256: hex('a'), sizeBytes: 10 },
    { id: 'b', path: 'models/b.onnx', sha256: hex('b'), sizeBytes: 20 },
  ],
};

describe('check-hashes', () => {
  it('passes when every file matches', async () => {
    const files: Record<string, { size: number; sha256: string }> = {
      'models/a.onnx': { size: 10, sha256: hex('a') },
      'models/b.onnx': { size: 20, sha256: hex('b') },
    };
    expect(await checkFiles(manifest, async (p) => files[p] ?? null)).toEqual([]);
  });

  it('reports a missing file, a wrong size and a wrong hash', async () => {
    const files: Record<string, { size: number; sha256: string }> = { 'models/a.onnx': { size: 11, sha256: hex('a') } };
    const bad = await checkFiles(manifest, async (p) => files[p] ?? null);
    expect(bad.map((p) => p.id)).toEqual(['a', 'b']);
    const wrongHash = await checkFiles(manifest, async () => ({ size: 10, sha256: hex('c') }));
    expect(wrongHash[0].problem).toContain('sha256');
  });

  it('flags TBD and malformed digests', () => {
    const m: Manifest = { models: [{ id: 'x', path: 'p', sha256: 'TBD', sizeBytes: 1 }] };
    expect(checkFormat(m)).toHaveLength(1);
  });

  it('the committed manifest has real digests for every entry', () => {
    const real = JSON.parse(readFileSync('public/manifest.json', 'utf8')) as Manifest;
    expect(checkFormat(real)).toEqual([]);
  });
});
