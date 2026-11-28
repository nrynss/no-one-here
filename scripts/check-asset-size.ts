// Fails when any file under dist/ is over the Workers static assets limit (25 MiB), so a deploy
// that wrangler would refuse is caught in CI instead.
// Usage: tsx scripts/check-asset-size.ts [--dir dist]
import { readdirSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const LIMIT_BYTES = 25 * 1024 * 1024;

export function findOversize(dir: string, limit = LIMIT_BYTES): { path: string; size: number }[] {
  const out: { path: string; size: number }[] = [];
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, e.name);
    if (e.isDirectory()) out.push(...findOversize(p, limit));
    else if (statSync(p).size > limit) out.push({ path: p, size: statSync(p).size });
  }
  return out;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const i = process.argv.indexOf('--dir');
  const dir = resolve(i >= 0 && process.argv[i + 1] ? process.argv[i + 1]! : 'dist');
  const bad = findOversize(dir);
  for (const b of bad) console.error(`over ${LIMIT_BYTES} bytes: ${b.path} (${b.size})`);
  if (bad.length) process.exit(1);
  console.log(`check-asset-size: no file in ${dir} is over 25 MiB`);
}
