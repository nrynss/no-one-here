// Verifies every public/manifest.json entry against the files on disk: SHA-256 and size.
// Usage: tsx scripts/check-hashes.ts [--dir <weights dir>] [--manifest <file>] [--format-only]
// Default manifests: public/manifest.json and public/audio-pack.json (the pre-rendered fixed lines).
//   --dir          where manifest paths are resolved (default .cache/weights)
//   --format-only  only check that every sha256 is a real 64-hex value (no files needed; for CI)
// Exit 0 when everything matches, 1 otherwise. G13 hooks call this.
import { createHash } from 'node:crypto';
import { createReadStream, existsSync, readFileSync, statSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Manifest } from '../cast/init.js';

export interface Problem {
  id: string;
  problem: string;
}

export const MANIFESTS = ['public/manifest.json', 'public/audio-pack.json', 'public/audio-pack-night-desk.json'];

const HEX64 = /^[0-9a-f]{64}$/;

export function checkFormat(manifest: Manifest): Problem[] {
  return manifest.models
    .filter((m) => !HEX64.test(m.sha256))
    .map((m) => ({ id: m.id, problem: `sha256 is not a 64-hex digest (${JSON.stringify(m.sha256)})` }));
}

export interface FileInfo {
  size: number;
  sha256: string;
}

// `read` returns null when the file is missing.
export async function checkFiles(manifest: Manifest, read: (path: string) => Promise<FileInfo | null>): Promise<Problem[]> {
  const out: Problem[] = [];
  for (const m of manifest.models) {
    const f = await read(m.path);
    if (!f) out.push({ id: m.id, problem: `missing file ${m.path}` });
    else if (f.size !== m.sizeBytes) out.push({ id: m.id, problem: `size ${f.size}, manifest says ${m.sizeBytes}` });
    else if (f.sha256 !== m.sha256.toLowerCase()) out.push({ id: m.id, problem: `sha256 ${f.sha256}, manifest says ${m.sha256}` });
  }
  return out;
}

export function hashFile(path: string): Promise<FileInfo> {
  return new Promise((res, rej) => {
    const h = createHash('sha256');
    createReadStream(path)
      .on('data', (c) => h.update(c))
      .on('error', rej)
      .on('end', () => res({ size: statSync(path).size, sha256: h.digest('hex') }));
  });
}

async function main(): Promise<number> {
  const args = process.argv.slice(2);
  const opt = (name: string, dflt: string) => {
    const i = args.indexOf(name);
    return i >= 0 && args[i + 1] ? args[i + 1] : dflt;
  };
  // Without --manifest, both the model manifest and the audio pack manifest are checked as one.
  const files = args.includes('--manifest') ? [opt('--manifest', '')] : MANIFESTS;
  const manifest: Manifest = { models: files.flatMap((f) => (JSON.parse(readFileSync(f, 'utf8')) as Manifest).models) };
  const dir = resolve(opt('--dir', '.cache/weights'));
  let problems = checkFormat(manifest);
  if (!args.includes('--format-only')) {
    problems = problems.concat(
      await checkFiles(manifest, async (p) => (existsSync(resolve(dir, p)) ? hashFile(resolve(dir, p)) : null)),
    );
  }
  for (const p of problems) console.error(`FAIL ${p.id}: ${p.problem}`);
  if (problems.length === 0) console.log(`ok: ${manifest.models.length} manifest entries verified`);
  return problems.length === 0 ? 0 : 1;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) process.exit(await main());
