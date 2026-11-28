// Uploads every file listed in public/manifest.json to R2 through the Cloudflare API.
// Usage: CLOUDFLARE_ACCOUNT_ID=... CLOUDFLARE_API_TOKEN=... pnpm upload-r2 [--dir <root>] [--bucket <name>] [--dry-run]
// <root> holds the local files at the same relative paths as the manifest (default: cwd, so ./models/...).
// A file is skipped when R2 already reports an ETag equal to its MD5.
// shortcut: whole-object PUT (no multipart); fine for the 250 MB files here, revisit above the API's body limit.
import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { readFile, stat } from 'node:fs/promises';
import { resolve, sep } from 'node:path';
import { pathToFileURL } from 'node:url';
import { Readable } from 'node:stream';

export interface Entry { path: string; sizeBytes?: number }
export interface Options { accountId: string; token: string; bucket: string; dir: string; dryRun: boolean; fetch?: typeof fetch }
export type Outcome = 'uploaded' | 'skipped' | 'missing' | 'failed';

/** Manifest paths must stay under models/ and may not climb out of the local dir. */
export function localPath(dir: string, rel: string): string | null {
  if (!/^models\/[A-Za-z0-9._\/-]+$/.test(rel) || rel.split('/').includes('..')) return null;
  const root = resolve(dir);
  const full = resolve(root, rel);
  return full.startsWith(root + sep) ? full : null;
}

export function md5(file: string): Promise<string> {
  return new Promise((res, rej) => {
    const h = createHash('md5');
    createReadStream(file).on('data', (c) => h.update(c)).on('error', rej).on('end', () => res(h.digest('hex')));
  });
}

const objectUrl = (o: Options, key: string) =>
  `https://api.cloudflare.com/client/v4/accounts/${o.accountId}/r2/buckets/${o.bucket}/objects/${key.split('/').map(encodeURIComponent).join('/')}`;

export async function uploadOne(o: Options, e: Entry): Promise<Outcome> {
  const f = o.fetch ?? fetch;
  const file = localPath(o.dir, e.path);
  if (!file) return 'failed';
  try {
    await stat(file);
  } catch {
    return 'missing';
  }
  const auth = { Authorization: `Bearer ${o.token}` };
  const head = await f(objectUrl(o, e.path), { method: 'HEAD', headers: auth });
  const etag = head.headers.get('ETag')?.replace(/^W\//, '').replace(/"/g, '');
  if (head.ok && etag && etag === (await md5(file))) return 'skipped';
  if (o.dryRun) return 'uploaded';
  const size = (await stat(file)).size;
  const res = await f(objectUrl(o, e.path), {
    method: 'PUT',
    headers: { ...auth, 'Content-Type': 'application/octet-stream', 'Content-Length': String(size) },
    body: Readable.toWeb(createReadStream(file)) as unknown as BodyInit,
    duplex: 'half',
  } as RequestInit);
  return res.ok ? 'uploaded' : 'failed';
}

export async function run(o: Options, entries: Entry[], log: (s: string) => void = console.log): Promise<Record<Outcome, number>> {
  const tally: Record<Outcome, number> = { uploaded: 0, skipped: 0, missing: 0, failed: 0 };
  for (const e of entries) {
    const r = await uploadOne(o, e);
    tally[r]++;
    log(`${r.padEnd(8)} ${e.path}`);
  }
  log(`\nuploaded ${tally.uploaded}, skipped ${tally.skipped}, missing ${tally.missing}, failed ${tally.failed}${o.dryRun ? ' (dry run)' : ''}`);
  return tally;
}

async function main(): Promise<number> {
  const a = process.argv.slice(2);
  const opt = (n: string, d: string) => (a.includes(n) ? (a[a.indexOf(n) + 1] ?? d) : d);
  const accountId = process.env.CLOUDFLARE_ACCOUNT_ID;
  const token = process.env.CLOUDFLARE_API_TOKEN;
  if (!accountId || !token) {
    console.error('Set CLOUDFLARE_ACCOUNT_ID and CLOUDFLARE_API_TOKEN.');
    return 2;
  }
  const manifest = JSON.parse(await readFile('public/manifest.json', 'utf8')) as { models: Entry[] };
  const t = await run(
    { accountId, token, bucket: opt('--bucket', 'no-one-here-assets'), dir: opt('--dir', '.'), dryRun: a.includes('--dry-run') },
    manifest.models,
  );
  return t.failed || t.missing ? 1 : 0;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) process.exit(await main());
