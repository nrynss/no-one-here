import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { MANIFESTS, checkFiles, checkFormat } from './check-hashes';
import type { Manifest } from '../cast/init';
import { lineKey, type PackManifest } from '../cast/audio-pack';
import { fixedLines } from '../shell/app/audio-lines';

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

  it('checks every committed audio pack manifest, with real digests', () => {
    expect(MANIFESTS).toContain('public/audio-pack-night-desk.json');
    for (const f of MANIFESTS) expect(checkFormat(JSON.parse(readFileSync(f, 'utf8')) as Manifest), f).toEqual([]);
  });

  it('the Night Desk pack holds a clip for every fixed line', async () => {
    const pack = JSON.parse(readFileSync('public/audio-pack-night-desk.json', 'utf8')) as PackManifest;
    const ids = new Set(pack.models.map((m) => m.id));
    const longNight = readFileSync('core/case/seeds/night-desk/endings/long-night.txt', 'utf8').trim().replace(/\s*\n+\s*/g, ' ');
    const lines = fixedLines(longNight, 'night-desk');
    const missing: string[] = [];
    for (const l of lines) if (!ids.has(await lineKey(l.voiceId, l.text))) missing.push(l.text);
    expect(missing).toEqual([]);
    expect(pack.models.length).toBe(lines.length);
  });
});
