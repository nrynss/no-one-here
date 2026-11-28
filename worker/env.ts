// Minimal binding types. Only what the Worker uses, so no @cloudflare/workers-types dependency.
export interface R2ObjectBodyLike {
  body: ReadableStream | null;
  httpEtag?: string;
  size?: number;
  httpMetadata?: { contentType?: string };
}

export interface R2BucketLike {
  get(key: string): Promise<R2ObjectBodyLike | null>;
  put(key: string, value: string | ArrayBuffer, options?: { httpMetadata?: { contentType?: string } }): Promise<unknown>;
  delete(key: string): Promise<void>;
}

export interface KVLike {
  get(key: string): Promise<string | null>;
  put(key: string, value: string, options?: { expirationTtl?: number }): Promise<void>;
  delete(key: string): Promise<void>;
}

export interface Env {
  R2: R2BucketLike;
  KV: KVLike;
  ASSETS: { fetch(request: Request): Promise<Response> };
  AUTH_SECRET: string;
  RESEND_API_KEY: string;
  /** Optional. Resend "from" address. */
  MAIL_FROM?: string;
}
