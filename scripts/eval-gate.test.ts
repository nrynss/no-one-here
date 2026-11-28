// @vitest-environment node
import { mkdtempSync, existsSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { downloadFile } from './eval-gate.js';

afterEach(() => vi.unstubAllGlobals());

describe('eval-gate downloadFile', () => {
  it('writes the file and leaves no .part behind', async () => {
    const dest = join(mkdtempSync(join(tmpdir(), 'eg-')), 'f.bin');
    vi.stubGlobal('fetch', async () => new Response('hello'));
    await downloadFile('http://x/f', dest);
    expect(readFileSync(dest, 'utf8')).toBe('hello');
    expect(existsSync(`${dest}.part`)).toBe(false);
  });
  it('an interrupted transfer leaves nothing at dest, so a rerun fetches again', async () => {
    const dest = join(mkdtempSync(join(tmpdir(), 'eg-')), 'f.bin');
    const body = new ReadableStream({
      start(c) {
        c.enqueue(new TextEncoder().encode('par'));
        c.error(new Error('connection lost'));
      },
    });
    vi.stubGlobal('fetch', async () => new Response(body));
    await expect(downloadFile('http://x/f', dest)).rejects.toThrow('connection lost');
    expect(existsSync(dest)).toBe(false);
    expect(existsSync(`${dest}.part`)).toBe(false);
  });
});
