// @vitest-environment node
import { mkdtemp, mkdir, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { MiB, localPath, plan, run, sign, type Options } from './upload-r2.js';

const base = { accountId: 'acc', accessKeyId: 'AK', secretAccessKey: 'SK', bucket: 'b', dryRun: false };

describe('upload-r2', () => {
  it('refuses paths outside models/', () => {
    expect(localPath('/x', 'models/a/b.onnx')).toMatch(/models\/a\/b\.onnx$/);
    for (const bad of ['../etc/passwd', 'models/../../etc', '/etc/passwd', 'saves/x', 'models/a b']) expect(localPath('/x', bad), bad).toBeNull();
  });
  it('plans a single PUT at or below 100 MiB and multipart above it', () => {
    expect(plan(100 * MiB)).toEqual({ multipart: false });
    expect(plan(100 * MiB + 1)).toEqual({ multipart: true, partSize: 64 * MiB, parts: 2 });
    expect(plan(405_883_392)).toEqual({ multipart: true, partSize: 64 * MiB, parts: 7 }); // the manifest's largest file
    expect(() => plan(10_001 * MiB, 0, MiB)).toThrow(/parts/);
  });
  it('signs without leaking the secret and sorts the query', () => {
    const s = sign(base as Options, 'PUT', 'models/a.bin', { uploadId: 'u', partNumber: '2' }, {});
    expect(s.url).toBe('https://acc.r2.cloudflarestorage.com/b/models/a.bin?partNumber=2&uploadId=u');
    expect(s.headers.authorization).toMatch(/^AWS4-HMAC-SHA256 Credential=AK\/\d{8}\/auto\/s3\/aws4_request, SignedHeaders=host;x-amz-content-sha256;x-amz-date, Signature=[0-9a-f]{64}$/);
    expect(JSON.stringify(s)).not.toContain('SK');
  });

  async function fixture() {
    const dir = await mkdtemp(join(tmpdir(), 'r2-'));
    await mkdir(join(dir, 'models'));
    await writeFile(join(dir, 'models/small.bin'), 'small');
    await writeFile(join(dir, 'models/big.bin'), 'AAAAABBBBBCC'); // 12 bytes
    return dir;
  }
  const calls: string[] = [];
  const fakeFetch = (heads: Record<string, string> = {}, failPart = 0) =>
    (async (u: string, init: RequestInit) => {
      const url = new URL(u);
      const q = url.search;
      calls.push(`${init.method} ${url.pathname.replace('/b/', '')}${q}`);
      if (init.method === 'HEAD') return heads[url.pathname] ? new Response(null, { headers: { ETag: `"${heads[url.pathname]}"` } }) : new Response(null, { status: 404 });
      if (init.method === 'POST' && q === '?uploads=') return new Response('<UploadId>U1</UploadId>');
      if (init.method === 'PUT' && url.searchParams.get('partNumber') === String(failPart)) return new Response('', { status: 500 });
      return new Response('', { status: 200, headers: { ETag: '"p"' } });
    }) as unknown as typeof fetch;

  it('sends small files as one PUT and large files as multipart parts', async () => {
    const dir = await fixture();
    calls.length = 0;
    const t = await run({ ...base, dir, fetch: fakeFetch(), multipartThreshold: 8, partSize: 5 }, [{ path: 'models/small.bin' }, { path: 'models/big.bin' }, { path: 'models/gone.bin' }], () => {});
    expect(t).toEqual({ uploaded: 2, skipped: 0, missing: 1, failed: 0 });
    expect(calls).toContain('PUT models/small.bin');
    expect(calls.filter((c) => c.startsWith('PUT models/big.bin?partNumber='))).toHaveLength(3); // 12 bytes / 5
    expect(calls).toContain('POST models/big.bin?uploadId=U1');
  });
  it('aborts the multipart upload when a part fails', async () => {
    const dir = await fixture();
    calls.length = 0;
    const t = await run({ ...base, dir, fetch: fakeFetch({}, 2), multipartThreshold: 8, partSize: 5 }, [{ path: 'models/big.bin' }], () => {});
    expect(t.failed).toBe(1);
    expect(calls).toContain('DELETE models/big.bin?uploadId=U1');
    expect(calls.some((c) => c.startsWith('POST models/big.bin?uploadId'))).toBe(false);
  });
  it('skips when the ETag matches (single and multipart form)', async () => {
    const dir = await fixture();
    const md5 = (b: Buffer | string) => createHash('md5').update(b).digest();
    const single = md5('small').toString('hex');
    const multi = createHash('md5').update(Buffer.concat([md5('AAAAA'), md5('BBBBB'), md5('CC')])).digest('hex') + '-3';
    calls.length = 0;
    const t = await run(
      { ...base, dir, fetch: fakeFetch({ '/b/models/small.bin': single, '/b/models/big.bin': multi }), multipartThreshold: 8, partSize: 5 },
      [{ path: 'models/small.bin' }, { path: 'models/big.bin' }],
      () => {},
    );
    expect(t).toEqual({ uploaded: 0, skipped: 2, missing: 0, failed: 0 });
    expect(calls.some((c) => c.startsWith('PUT'))).toBe(false);
  });
});
