// Uploads every file listed in public/manifest.json to R2 through R2's S3-compatible API.
// Usage: CLOUDFLARE_ACCOUNT_ID=... R2_ACCESS_KEY_ID=... R2_SECRET_ACCESS_KEY=... \
//        pnpm upload-r2 [--dir <root>] [--bucket <name>] [--dry-run]
// <root> holds the local files at the same relative paths as the manifest (default: cwd, so ./models/...).
// Files up to 100 MiB go up in one PUT. Larger ones (the manifest has a 405 MB file) use multipart upload
// with 64 MiB parts, and a failed upload is aborted so no orphan parts are left.
// A file is skipped when the ETag R2 reports equals the one we compute locally (MD5, or the
// multipart "md5-of-part-md5s-N" form for the same part size).
import { createHash, createHmac } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { open, readFile, stat } from 'node:fs/promises';
import { resolve, sep } from 'node:path';
import { pathToFileURL } from 'node:url';

export interface Entry { path: string; sizeBytes?: number }
export interface Options {
  accountId: string;
  accessKeyId: string;
  secretAccessKey: string;
  bucket: string;
  dir: string;
  dryRun: boolean;
  fetch?: typeof fetch;
  /** Above this size, use multipart. Default 100 MiB. */
  multipartThreshold?: number;
  /** Multipart part size. Default 64 MiB. S3 minimum is 5 MiB except for the last part. */
  partSize?: number;
}
export type Outcome = 'uploaded' | 'skipped' | 'missing' | 'failed';

export const MiB = 1024 * 1024;
const MAX_PARTS = 10_000;

/** Single PUT, or how many parts of what size. */
export function plan(size: number, threshold = 100 * MiB, partSize = 64 * MiB): { multipart: false } | { multipart: true; partSize: number; parts: number } {
  if (size <= threshold) return { multipart: false };
  const parts = Math.ceil(size / partSize);
  if (parts > MAX_PARTS) throw new Error(`file needs ${parts} parts (max ${MAX_PARTS}); raise the part size`);
  return { multipart: true, partSize, parts };
}

/** Manifest paths must stay under models/ and may not climb out of the local dir. */
export function localPath(dir: string, rel: string): string | null {
  if (!/^models\/[A-Za-z0-9._\/-]+$/.test(rel) || rel.split('/').includes('..')) return null;
  const root = resolve(dir);
  const full = resolve(root, rel);
  return full.startsWith(root + sep) ? full : null;
}

const hex = (b: Buffer) => b.toString('hex');
const sha256 = (s: string | Buffer) => createHash('sha256').update(s).digest('hex');
const hmac = (k: string | Buffer, s: string) => createHmac('sha256', k).update(s).digest();
const enc = (s: string) => encodeURIComponent(s).replace(/[!'()*]/g, (c) => '%' + c.charCodeAt(0).toString(16).toUpperCase());

/** AWS Signature V4 for R2 (region "auto", service "s3", unsigned payload over TLS). */
export function sign(o: Options, method: string, key: string, query: Record<string, string>, extra: Record<string, string>, now = new Date()) {
  const host = `${o.accountId}.r2.cloudflarestorage.com`;
  const amz = now.toISOString().replace(/[-:]|\.\d{3}/g, '');
  const day = amz.slice(0, 8);
  const path = '/' + [o.bucket, ...key.split('/')].map(enc).join('/');
  const qs = Object.entries(query).sort(([a], [b]) => (a < b ? -1 : 1)).map(([k, v]) => `${enc(k)}=${enc(v)}`).join('&');
  const hdrs: Record<string, string> = { host, 'x-amz-content-sha256': 'UNSIGNED-PAYLOAD', 'x-amz-date': amz };
  for (const [k, v] of Object.entries(extra)) hdrs[k.toLowerCase()] = v;
  const names = Object.keys(hdrs).sort();
  const canonical = [method, path, qs, ...names.map((n) => `${n}:${hdrs[n]!.trim()}`), '', names.join(';'), 'UNSIGNED-PAYLOAD'].join('\n');
  const scope = `${day}/auto/s3/aws4_request`;
  const toSign = ['AWS4-HMAC-SHA256', amz, scope, sha256(canonical)].join('\n');
  const k = hmac(hmac(hmac(hmac('AWS4' + o.secretAccessKey, day), 'auto'), 's3'), 'aws4_request');
  const headers: Record<string, string> = {
    ...hdrs,
    authorization: `AWS4-HMAC-SHA256 Credential=${o.accessKeyId}/${scope}, SignedHeaders=${names.join(';')}, Signature=${hex(hmac(k, toSign))}`,
  };
  delete headers.host; // fetch sets Host itself
  return { url: `https://${host}${path}${qs ? '?' + qs : ''}`, headers };
}

async function call(o: Options, method: string, key: string, query: Record<string, string> = {}, body?: Buffer, extra: Record<string, string> = {}) {
  const s = sign(o, method, key, query, extra);
  return (o.fetch ?? fetch)(s.url, { method, headers: s.headers, body: body as BodyInit | undefined });
}

/** ETag R2 would report for this file under the given plan. */
export async function localEtag(file: string, size: number, p: ReturnType<typeof plan>): Promise<string> {
  if (!p.multipart) {
    return new Promise((res, rej) => {
      const h = createHash('md5');
      createReadStream(file).on('data', (c) => h.update(c)).on('error', rej).on('end', () => res(h.digest('hex')));
    });
  }
  const fh = await open(file, 'r');
  try {
    const sums: Buffer[] = [];
    for (let i = 0; i < p.parts; i++) {
      const buf = Buffer.alloc(Math.min(p.partSize, size - i * p.partSize));
      await fh.read(buf, 0, buf.length, i * p.partSize);
      sums.push(createHash('md5').update(buf).digest());
    }
    return `${createHash('md5').update(Buffer.concat(sums)).digest('hex')}-${p.parts}`;
  } finally {
    await fh.close();
  }
}

async function putMultipart(o: Options, key: string, file: string, size: number, p: { partSize: number; parts: number }): Promise<boolean> {
  const init = await call(o, 'POST', key, { uploads: '' });
  const id = /<UploadId>([^<]+)<\/UploadId>/.exec(await init.text())?.[1];
  if (!init.ok || !id) return false;
  const fh = await open(file, 'r');
  try {
    const etags: string[] = [];
    for (let i = 0; i < p.parts; i++) {
      const buf = Buffer.alloc(Math.min(p.partSize, size - i * p.partSize));
      await fh.read(buf, 0, buf.length, i * p.partSize);
      const r = await call(o, 'PUT', key, { partNumber: String(i + 1), uploadId: id }, buf);
      const etag = r.headers.get('ETag');
      if (!r.ok || !etag) throw new Error(`part ${i + 1} failed (${r.status})`);
      etags.push(etag);
    }
    const xml = `<CompleteMultipartUpload>${etags.map((e, i) => `<Part><PartNumber>${i + 1}</PartNumber><ETag>${e}</ETag></Part>`).join('')}</CompleteMultipartUpload>`;
    const done = await call(o, 'POST', key, { uploadId: id }, Buffer.from(xml), { 'content-type': 'application/xml' });
    return done.ok;
  } catch {
    await call(o, 'DELETE', key, { uploadId: id }).catch(() => undefined);
    return false;
  } finally {
    await fh.close();
  }
}

export async function uploadOne(o: Options, e: Entry): Promise<Outcome> {
  const file = localPath(o.dir, e.path);
  if (!file) return 'failed';
  let size: number;
  try {
    size = (await stat(file)).size;
  } catch {
    return 'missing';
  }
  const p = plan(size, o.multipartThreshold, o.partSize);
  const head = await call(o, 'HEAD', e.path);
  const etag = head.headers.get('ETag')?.replace(/"/g, '');
  if (head.ok && etag && etag === (await localEtag(file, size, p))) return 'skipped';
  if (o.dryRun) return 'uploaded';
  if (p.multipart) return (await putMultipart(o, e.path, file, size, p)) ? 'uploaded' : 'failed';
  const res = await call(o, 'PUT', e.path, {}, await readFile(file), { 'content-type': 'application/octet-stream' });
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
  const { CLOUDFLARE_ACCOUNT_ID: accountId, R2_ACCESS_KEY_ID: accessKeyId, R2_SECRET_ACCESS_KEY: secretAccessKey } = process.env;
  if (!accountId || !accessKeyId || !secretAccessKey) {
    console.error('Set CLOUDFLARE_ACCOUNT_ID, R2_ACCESS_KEY_ID and R2_SECRET_ACCESS_KEY.');
    return 2;
  }
  // The model files and the audio pack (public/audio-pack.json) go up together.
  const models: Entry[] = [];
  for (const f of ['public/manifest.json', 'public/audio-pack.json']) models.push(...((JSON.parse(await readFile(f, 'utf8')) as { models: Entry[] }).models));
  const t = await run(
    { accountId, accessKeyId, secretAccessKey, bucket: opt('--bucket', 'no-one-here-assets'), dir: opt('--dir', '.'), dryRun: a.includes('--dry-run') },
    models,
  );
  return t.failed || t.missing ? 1 : 0;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) process.exit(await main());
