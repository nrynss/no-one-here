import { readFileSync } from 'node:fs';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { lookupCity } from './lookup';

let calls = 0;
beforeAll(() => {
  const data = readFileSync('public/geo.bin');
  const ab = data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength);
  vi.stubGlobal('fetch', vi.fn(async () => { calls++; return new Response(ab); }));
});

describe('lookupCity', () => {
  it('finds a London-area place', async () => {
    const p = await lookupCity(51.5, -0.1);
    expect(p.country).toBe('United Kingdom');
    expect(p.city).toBe('London');
  });
  it('finds a New York-area place', async () => {
    const p = await lookupCity(40.7, -74.0);
    expect(p.country).toBe('United States of America');
    expect(p.city).toBe('New York');
  });
  it('fetches the table once', async () => {
    await lookupCity(48.85, 2.35);
    expect(calls).toBe(1);
  });
  it('rejects non-finite input', async () => {
    await expect(lookupCity(NaN, 0)).rejects.toThrow(RangeError);
  });
});
