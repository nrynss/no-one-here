// @vitest-environment node
import { mkdtemp, mkdir, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { localPath, run } from './upload-r2.js';

describe('upload-r2', () => {
  it('refuses paths outside models/', () => {
    expect(localPath('/x', 'models/a/b.onnx')).toMatch(/models\/a\/b\.onnx$/);
    for (const bad of ['../etc/passwd', 'models/../../etc', '/etc/passwd', 'saves/x', 'models/a b']) expect(localPath('/x', bad), bad).toBeNull();
  });
  it('uploads changed files, skips matching ETags, reports missing', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'r2-'));
    await mkdir(join(dir, 'models'));
    await writeFile(join(dir, 'models/same.bin'), 'same');
    await writeFile(join(dir, 'models/new.bin'), 'new');
    const calls: string[] = [];
    const md5 = createHash('md5').update('same').digest('hex');
    const fakeFetch = (async (u: string, init: RequestInit) => {
      calls.push(`${init.method} ${u.split('/objects/')[1]}`);
      if (init.method === 'HEAD') return new Response(null, { status: u.endsWith('same.bin') ? 200 : 404, headers: u.endsWith('same.bin') ? { ETag: `"${md5}"` } : {} });
      return new Response('{}', { status: 200 });
    }) as unknown as typeof fetch;
    const t = await run(
      { accountId: 'a', token: 't', bucket: 'b', dir, dryRun: false, fetch: fakeFetch },
      [{ path: 'models/same.bin' }, { path: 'models/new.bin' }, { path: 'models/gone.bin' }],
      () => {},
    );
    expect(t).toEqual({ uploaded: 1, skipped: 1, missing: 1, failed: 0 });
    expect(calls).toContain('PUT models/new.bin');
    expect(calls).not.toContain('PUT models/same.bin');
  });
});
