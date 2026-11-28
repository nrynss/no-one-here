import type { Env } from './env.js';

export const MAGIC_TTL_S = 15 * 60;
export const SESSION_TTL_S = 30 * 24 * 60 * 60;
export const MAX_SAVE_BYTES = 64 * 1024;
export const SAVE_LIMIT_PER_HOUR = 10;
const MAIL_LIMIT_PER_HOUR = 5;
const IP_LIMIT_PER_HOUR = 20;
export const COOKIE = '__Host-session';

const enc = new TextEncoder();
const dec = new TextDecoder();

// ---------- base64url + HMAC JWT (HS256 only) ----------

function b64u(bytes: Uint8Array): string {
  let s = '';
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function unb64u(s: string): Uint8Array<ArrayBuffer> | null {
  if (!/^[A-Za-z0-9_-]*$/.test(s)) return null;
  try {
    const bin = atob(s.replace(/-/g, '+').replace(/_/g, '/'));
    return Uint8Array.from(bin, (c) => c.charCodeAt(0));
  } catch {
    return null;
  }
}

function hmacKey(secret: string, usage: 'sign' | 'verify'): Promise<CryptoKey> {
  return crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, [usage]);
}

export interface Claims {
  purpose: 'magic' | 'session';
  sub: string; // magic: normalised email. session: accountId
  iat: number;
  exp: number;
  jti?: string;
}

export async function signJwt(claims: Claims, secret: string): Promise<string> {
  const head = b64u(enc.encode(JSON.stringify({ alg: 'HS256', typ: 'JWT' })));
  const body = b64u(enc.encode(JSON.stringify(claims)));
  const sig = new Uint8Array(await crypto.subtle.sign('HMAC', await hmacKey(secret, 'sign'), enc.encode(`${head}.${body}`)));
  return `${head}.${body}.${b64u(sig)}`;
}

/** Verifies alg (pinned to HS256), signature (constant time via subtle.verify), purpose and expiry. */
export async function verifyJwt(
  token: string,
  secret: string,
  purpose: Claims['purpose'],
  now = Math.floor(Date.now() / 1000),
): Promise<Claims | null> {
  if (!secret || token.length > 2048) return null;
  const parts = token.split('.');
  if (parts.length !== 3) return null;
  const [h, b, s] = parts as [string, string, string];
  const headBytes = unb64u(h);
  const sig = unb64u(s);
  const bodyBytes = unb64u(b);
  if (!headBytes || !sig || !bodyBytes) return null;
  let header: { alg?: unknown; typ?: unknown };
  try {
    header = JSON.parse(dec.decode(headBytes));
  } catch {
    return null;
  }
  if (header.alg !== 'HS256') return null; // rejects "none" and any other alg
  const ok = await crypto.subtle.verify('HMAC', await hmacKey(secret, 'verify'), sig, enc.encode(`${h}.${b}`));
  if (!ok) return null;
  let claims: Claims;
  try {
    claims = JSON.parse(dec.decode(bodyBytes));
  } catch {
    return null;
  }
  if (claims.purpose !== purpose) return null;
  if (typeof claims.sub !== 'string' || !claims.sub) return null;
  if (typeof claims.exp !== 'number' || claims.exp <= now) return null;
  return claims;
}

// ---------- helpers ----------

function json(status: number, body: unknown, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', ...headers },
  });
}

async function sha256Hex(s: string): Promise<string> {
  const d = new Uint8Array(await crypto.subtle.digest('SHA-256', enc.encode(s)));
  return [...d].map((x) => x.toString(16).padStart(2, '0')).join('');
}

const EMAIL_RE = /^[^\s@<>()[\]\\,;:"]+@[^\s@<>()[\]\\,;:"]+\.[^\s@<>()[\]\\,;:"]{2,}$/;

export function normaliseEmail(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const e = raw.trim().toLowerCase();
  if (e.length > 254 || !EMAIL_RE.test(e)) return null;
  return e;
}

/** Read a body, giving up at `max` bytes. Never buffers more than max + one chunk. */
async function readLimited(request: Request, max: number): Promise<string | null> {
  const declared = Number(request.headers.get('Content-Length'));
  if (Number.isFinite(declared) && declared > max) return null;
  if (!request.body) return '';
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > max) {
      await reader.cancel();
      return null;
    }
    chunks.push(value);
  }
  const all = new Uint8Array(total);
  let off = 0;
  for (const c of chunks) {
    all.set(c, off);
    off += c.byteLength;
  }
  return dec.decode(all);
}

/** Cross-site writes are refused. SameSite=Strict is the main guard; this is the second. */
function sameOrigin(request: Request): boolean {
  const origin = request.headers.get('Origin');
  return origin === null || origin === new URL(request.url).origin;
}

/**
 * KV counter. shortcut: KV has no atomic increment, so concurrent requests can slip a few
 * extra writes past the limit; move to a Durable Object if exact limits matter.
 */
async function hit(env: Env, key: string, limit: number): Promise<boolean> {
  const n = Number((await env.KV.get(key)) ?? 0);
  if (n >= limit) return false;
  await env.KV.put(key, String(n + 1), { expirationTtl: 2 * 3600 });
  return true;
}

const hourSlot = (now = Date.now()) => Math.floor(now / 3_600_000);

function cookieValue(request: Request): string | null {
  for (const part of (request.headers.get('Cookie') ?? '').split(';')) {
    const i = part.indexOf('=');
    if (i > 0 && part.slice(0, i).trim() === COOKIE) return part.slice(i + 1).trim();
  }
  return null;
}

const sessionCookie = (value: string, maxAge: number) =>
  `${COOKIE}=${value}; Path=/; Max-Age=${maxAge}; HttpOnly; Secure; SameSite=Strict`;

interface AccountRecord {
  emailHash: string;
  created: number;
}

/** Returns accountId only if the token is valid AND the account record still exists. */
async function authenticate(request: Request, env: Env): Promise<string | null> {
  const tok = cookieValue(request);
  if (!tok) return null;
  const claims = await verifyJwt(tok, env.AUTH_SECRET, 'session');
  if (!claims) return null;
  return (await env.KV.get(`account:${claims.sub}`)) ? claims.sub : null;
}

// ---------- /auth ----------

export async function handleAuth(request: Request, env: Env): Promise<Response> {
  const url = new URL(request.url);
  const { method } = request;
  const p = url.pathname;

  if (p === '/auth/request' && method === 'POST') return authRequest(request, env, url);
  if (p === '/auth/verify' && method === 'GET') return authVerify(env, url);
  if (p === '/auth/session' && method === 'DELETE') {
    if (!sameOrigin(request)) return json(403, { error: 'forbidden' });
    return json(200, { ok: true }, { 'Set-Cookie': sessionCookie('', 0) });
  }
  if (p === '/auth' && method === 'DELETE') return authDelete(request, env);
  return json(404, { error: 'not_found' });
}

async function authRequest(request: Request, env: Env, url: URL): Promise<Response> {
  if (!sameOrigin(request)) return json(403, { error: 'forbidden' });
  if (!env.AUTH_SECRET || !env.RESEND_API_KEY) return json(503, { error: 'unavailable' });
  const text = await readLimited(request, 1024);
  if (text === null) return json(413, { error: 'too_large' });
  let email: string | null = null;
  try {
    email = normaliseEmail((JSON.parse(text) as { email?: unknown }).email);
  } catch {
    /* falls through to 400 */
  }
  if (!email) return json(400, { error: 'invalid_email' });

  const slot = hourSlot();
  const emailHash = await sha256Hex(email);
  const ip = request.headers.get('CF-Connecting-IP');
  if (ip && !(await hit(env, `ratelimit:authip:${await sha256Hex(ip)}:${slot}`, IP_LIMIT_PER_HOUR))) {
    return json(429, { error: 'rate_limited' });
  }
  // Same 202 whether or not the address is known, and whether or not it was throttled,
  // so the response never reveals anything about an address.
  if (await hit(env, `ratelimit:auth:${emailHash}:${slot}`, MAIL_LIMIT_PER_HOUR)) {
    const now = Math.floor(Date.now() / 1000);
    const token = await signJwt(
      { purpose: 'magic', sub: email, iat: now, exp: now + MAGIC_TTL_S, jti: crypto.randomUUID() },
      env.AUTH_SECRET,
    );
    const link = `${url.origin}/auth/verify?token=${token}`;
    const res = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: { Authorization: `Bearer ${env.RESEND_API_KEY}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        from: env.MAIL_FROM ?? 'The Hum <login@mail.invalid>',
        to: [email],
        subject: 'Your sign-in link',
        text: `Open this link within 15 minutes to sign in:\n\n${link}\n\nIf you did not ask for it, ignore this email.`,
      }),
    });
    if (!res.ok) return json(502, { error: 'mail_failed' });
  }
  return json(202, { ok: true });
}

async function authVerify(env: Env, url: URL): Promise<Response> {
  const token = url.searchParams.get('token') ?? '';
  const claims = await verifyJwt(token, env.AUTH_SECRET, 'magic');
  if (!claims || !claims.jti) return json(400, { error: 'invalid_token' });

  // One use only. shortcut: KV is eventually consistent, so two fast replays on different
  // edges could both pass; the 15-minute expiry bounds that.
  const used = `used:${claims.jti}`;
  if (await env.KV.get(used)) return json(400, { error: 'invalid_token' });
  await env.KV.put(used, '1', { expirationTtl: MAGIC_TTL_S + 60 });

  const emailHash = await sha256Hex(claims.sub);
  let accountId = await env.KV.get(`email:${emailHash}`);
  if (!accountId) {
    accountId = crypto.randomUUID();
    const rec: AccountRecord = { emailHash, created: Date.now() };
    await env.KV.put(`email:${emailHash}`, accountId);
    await env.KV.put(`account:${accountId}`, JSON.stringify(rec));
  }
  const now = Math.floor(Date.now() / 1000);
  const session = await signJwt(
    { purpose: 'session', sub: accountId, iat: now, exp: now + SESSION_TTL_S },
    env.AUTH_SECRET,
  );
  // Fixed target: no user-controlled redirect.
  return new Response(null, {
    status: 302,
    headers: { Location: '/', 'Set-Cookie': sessionCookie(session, SESSION_TTL_S), 'Cache-Control': 'no-store' },
  });
}

async function authDelete(request: Request, env: Env): Promise<Response> {
  if (!sameOrigin(request)) return json(403, { error: 'forbidden' });
  const id = await authenticate(request, env);
  if (!id) return json(401, { error: 'unauthorized' });
  const rec = JSON.parse((await env.KV.get(`account:${id}`)) ?? '{}') as Partial<AccountRecord>;
  await env.R2.delete(`saves/${id}`);
  await env.KV.delete(`account:${id}`);
  if (rec.emailHash) await env.KV.delete(`email:${rec.emailHash}`);
  return json(200, { ok: true }, { 'Set-Cookie': sessionCookie('', 0) });
}

// ---------- /save ----------

export async function handleSave(request: Request, env: Env): Promise<Response> {
  const { method } = request;
  if (method !== 'GET' && method !== 'POST' && method !== 'DELETE') {
    return json(405, { error: 'method_not_allowed' }, { Allow: 'GET, POST, DELETE' });
  }
  if (method !== 'GET' && !sameOrigin(request)) return json(403, { error: 'forbidden' });
  const id = await authenticate(request, env);
  if (!id) return json(401, { error: 'unauthorized' });
  const key = `saves/${id}`;

  if (method === 'GET') {
    const obj = await env.R2.get(key);
    if (!obj) return json(404, { error: 'no_save' });
    return new Response(obj.body, { headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });
  }
  if (method === 'DELETE') {
    await env.R2.delete(key);
    return json(200, { ok: true });
  }

  // POST
  if (!(request.headers.get('Content-Type') ?? '').toLowerCase().startsWith('application/json')) {
    return json(415, { error: 'json_required' });
  }
  const text = await readLimited(request, MAX_SAVE_BYTES);
  if (text === null) return json(413, { error: 'too_large' });
  try {
    const v: unknown = JSON.parse(text);
    if (typeof v !== 'object' || v === null || Array.isArray(v)) throw new Error('not an object');
  } catch {
    return json(400, { error: 'invalid_json' });
  }
  if (!(await hit(env, `ratelimit:${id}:${hourSlot()}`, SAVE_LIMIT_PER_HOUR))) {
    return json(429, { error: 'rate_limited' }, { 'Retry-After': '3600' });
  }
  await env.R2.put(key, text, { httpMetadata: { contentType: 'application/json' } });
  return json(200, { ok: true });
}
