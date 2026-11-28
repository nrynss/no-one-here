import { describe, expect, it } from 'vitest';
import { isOffOrigin } from './off-origin.js';

describe('isOffOrigin', () => {
  const o = 'http://127.0.0.1:5173';
  it('flags another host, port or scheme', () => {
    expect(isOffOrigin('https://cdn.jsdelivr.net/npm/x.wasm', o)).toBe(true);
    expect(isOffOrigin('http://127.0.0.1:9999/a', o)).toBe(true);
    expect(isOffOrigin('https://127.0.0.1:5173/a', o)).toBe(true);
  });
  it('passes the same origin and in-page URLs', () => {
    expect(isOffOrigin('http://127.0.0.1:5173/models/kokoro/ort/a.wasm?x=1', o)).toBe(false);
    expect(isOffOrigin('blob:http://127.0.0.1:5173/abc', o)).toBe(false);
    expect(isOffOrigin('data:text/plain,hi', o)).toBe(false);
  });
});
