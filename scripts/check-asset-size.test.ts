import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { findOversize } from './check-asset-size.js';

describe('findOversize', () => {
  it('finds files over the limit in nested folders and ignores the rest', () => {
    const d = mkdtempSync(join(tmpdir(), 'assets-'));
    mkdirSync(join(d, 'assets'));
    writeFileSync(join(d, 'small.js'), 'x');
    writeFileSync(join(d, 'assets', 'edge.wasm'), Buffer.alloc(100));
    writeFileSync(join(d, 'assets', 'big.wasm'), Buffer.alloc(101));
    expect(findOversize(d, 100).map((f) => f.path)).toEqual([join(d, 'assets', 'big.wasm')]);
  });
});
