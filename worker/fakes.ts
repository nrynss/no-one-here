import type { Env, KVLike, R2BucketLike } from './env.js';

export class FakeKV implements KVLike {
  data = new Map<string, string>();
  async get(k: string) { return this.data.get(k) ?? null; }
  async put(k: string, v: string) { this.data.set(k, v); }
  async delete(k: string) { this.data.delete(k); }
}

export class FakeR2 implements R2BucketLike {
  data = new Map<string, { body: string; contentType?: string }>();
  gets: string[] = [];
  async get(k: string) {
    this.gets.push(k);
    const o = this.data.get(k);
    if (!o) return null;
    return {
      body: new Response(o.body).body,
      size: o.body.length,
      httpEtag: '"abc"',
      httpMetadata: o.contentType ? { contentType: o.contentType } : undefined,
    };
  }
  async put(k: string, v: string | ArrayBuffer, o?: { httpMetadata?: { contentType?: string } }) {
    this.data.set(k, { body: String(v), contentType: o?.httpMetadata?.contentType });
  }
  async delete(k: string) { this.data.delete(k); }
}

export function makeEnv(): Env & { KV: FakeKV; R2: FakeR2 } {
  return {
    KV: new FakeKV(),
    R2: new FakeR2(),
    ASSETS: { fetch: async () => new Response('spa-shell', { status: 200 }) },
    AUTH_SECRET: 'test-secret-not-real',
    RESEND_API_KEY: 'test-resend-key',
  };
}
