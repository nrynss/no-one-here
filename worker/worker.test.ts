// @vitest-environment node
import { afterEach, describe, expect, it, vi } from 'vitest';
import worker, { r2KeyFor } from './index.js';
import { COOKIE, MAX_SAVE_BYTES, signJwt, verifyJwt, normaliseEmail } from './account.js';
import { makeEnv } from './fakes.js';

const ORIGIN = 'https://hum.example';
const req = (path: string, init: RequestInit = {}) => new Request(ORIGIN + path, init);
const now = () => Math.floor(Date.now() / 1000);

afterEach(() => vi.unstubAllGlobals());

async function signIn(env = makeEnv()) {
  let link = '';
  vi.stubGlobal('fetch', async (_u: string, init: RequestInit) => {
    link = JSON.parse(init.body as string).text.match(/https:\/\/\S+/)[0];
    return new Response('{}', { status: 200 });
  });
  const r = await worker.fetch(
    req('/auth/request', { method: 'POST', body: JSON.stringify({ email: 'A@b.co' }) }),
    env,
  );
  expect(r.status).toBe(202);
  const v = await worker.fetch(req(new URL(link).pathname + new URL(link).search), env);
  const cookie = v.headers.get('Set-Cookie')!.split(';')[0]!;
  return { env, cookie, verify: v, link };
}

const save = (cookie: string, body: string, extra: RequestInit = {}) =>
  req('/save', { method: 'POST', body, headers: { Cookie: cookie, 'Content-Type': 'application/json' }, ...extra });

describe('R2 routing (12.1)', () => {
  it('serves models with immutable cache headers and a wasm type', async () => {
    const env = makeEnv();
    env.R2.data.set('models/kokoro/ort/a.wasm', { body: 'x' });
    const r = await worker.fetch(req('/models/kokoro/ort/a.wasm'), env);
    expect(r.status).toBe(200);
    expect(r.headers.get('Cache-Control')).toBe('public, max-age=31536000, immutable');
    expect(r.headers.get('Content-Type')).toBe('application/wasm');
    expect(await r.text()).toBe('x');
  });
  it('404s a missing object and falls through to ASSETS otherwise', async () => {
    const env = makeEnv();
    expect((await worker.fetch(req('/models/none.bin'), env)).status).toBe(404);
    expect(await (await worker.fetch(req('/anything'), env)).text()).toBe('spa-shell');
  });
  it('has no R2 route for /artefacts (public/artefacts is served by Workers assets)', async () => {
    const env = makeEnv();
    env.R2.data.set('artefacts/a.html', { body: 'from-r2' });
    expect(r2KeyFor('/artefacts/a.html')).toBeNull();
    expect(await (await worker.fetch(req('/artefacts/a.html'), env)).text()).toBe('spa-shell');
    expect(env.R2.gets).toEqual([]);
  });
  it('refuses traversal, encoded traversal and other prefixes', async () => {
    const env = makeEnv();
    env.R2.data.set('saves/x', { body: 'secret' });
    for (const p of ['/models/../saves/x', '/models/%2e%2e/saves/x', '/models/..%2fsaves/x', '/models/a%5c..%5cb', '/models//x', '/models/']) {
      const r = await worker.fetch(req(p), env);
      expect(await r.text(), p).not.toBe('secret');
      // Paths the URL parser flattens (/models/../x) leave the R2 routes entirely.
      expect([404, 200], p).toContain(r.status);
    }
    expect(env.R2.gets).toEqual([]);
    expect(r2KeyFor('/models/%00x')).toBeNull();
    expect(r2KeyFor('/saves/x')).toBeNull();
  });
  it('rejects writes to the file server', async () => {
    expect((await worker.fetch(req('/models/x', { method: 'PUT', body: 'z' }), makeEnv())).status).toBe(405);
  });
});

describe('cross-origin isolation (15b)', () => {
  const both = { coop: 'same-origin', coep: 'require-corp' };
  const seen = (r: Response) => ({ coop: r.headers.get('Cross-Origin-Opener-Policy'), coep: r.headers.get('Cross-Origin-Embedder-Policy') });
  it('is on R2 hits, R2 misses, 405s, asset fallthrough, auth and save responses', async () => {
    const env = makeEnv();
    env.R2.data.set('models/a.wasm', { body: 'x' });
    const calls = [
      req('/models/a.wasm'),
      req('/models/none.bin'),
      req('/models/x', { method: 'PUT', body: 'z' }),
      req('/anything'),
      req('/auth/verify?token=bad'),
      req('/save'),
    ];
    for (const c of calls) expect(seen(await worker.fetch(c, env)), c.url).toEqual(both);
  });
  it('is on a redirect and a HEAD request', async () => {
    const env = makeEnv();
    env.R2.data.set('models/a.wasm', { body: 'x' });
    expect(seen(await worker.fetch(req('/models/a.wasm', { method: 'HEAD' }), env))).toEqual(both);
    const { verify } = await signIn();
    expect(seen(verify)).toEqual(both);
  });
});

describe('JWT', () => {
  const claims = (o = {}) => ({ purpose: 'session' as const, sub: 'u', iat: now(), exp: now() + 60, ...o });
  it('round-trips', async () => {
    expect((await verifyJwt(await signJwt(claims(), 's'), 's', 'session'))?.sub).toBe('u');
  });
  it('rejects wrong secret, expiry, wrong purpose, tampered body', async () => {
    const t = await signJwt(claims(), 's');
    expect(await verifyJwt(t, 'other', 'session')).toBeNull();
    expect(await verifyJwt(await signJwt(claims({ exp: now() - 1 }), 's'), 's', 'session')).toBeNull();
    expect(await verifyJwt(t, 's', 'magic')).toBeNull();
    const [h, , sig] = t.split('.');
    const forged = btoa(JSON.stringify(claims({ sub: 'admin' }))).replace(/=+$/, '');
    expect(await verifyJwt(`${h}.${forged}.${sig}`, 's', 'session')).toBeNull();
  });
  it('rejects alg none and alg switching', async () => {
    const b64 = (o: object) => btoa(JSON.stringify(o)).replace(/=+$/, '');
    const body = b64(claims());
    expect(await verifyJwt(`${b64({ alg: 'none' })}.${body}.`, 's', 'session')).toBeNull();
    const t = await signJwt(claims(), 's');
    const [, b, sig] = t.split('.');
    expect(await verifyJwt(`${b64({ alg: 'HS512' })}.${b}.${sig}`, 's', 'session')).toBeNull();
  });
  it('rejects an empty secret', async () => {
    expect(await verifyJwt(await signJwt(claims(), 's'), '', 'session')).toBeNull();
  });
});

describe('email validation (12.2)', () => {
  it('accepts and normalises, refuses junk', () => {
    expect(normaliseEmail(' A@B.co ')).toBe('a@b.co');
    for (const bad of ['', 'a', 'a@b', 'a b@c.de', '<x>@y.zz', 'a@b.c\nBcc: x@y.zz', 5, null, 'a'.repeat(250) + '@b.co']) {
      expect(normaliseEmail(bad), String(bad)).toBeNull();
    }
  });
  it('POST /auth/request answers 400 for bad email and sends nothing', async () => {
    const f = vi.fn();
    vi.stubGlobal('fetch', f);
    const r = await worker.fetch(req('/auth/request', { method: 'POST', body: '{"email":"nope"}' }), makeEnv());
    expect(r.status).toBe(400);
    expect(f).not.toHaveBeenCalled();
  });
  it('refuses a cross-origin request', async () => {
    const r = await worker.fetch(
      req('/auth/request', { method: 'POST', body: '{"email":"a@b.co"}', headers: { Origin: 'https://evil.example' } }),
      makeEnv(),
    );
    expect(r.status).toBe(403);
  });
});

describe('verify and session (12.3)', () => {
  it('issues a hardened cookie and redirects to a fixed path', async () => {
    const { verify, link } = await signIn();
    expect(verify.status).toBe(302);
    expect(verify.headers.get('Location')).toBe('/');
    const c = verify.headers.get('Set-Cookie')!;
    for (const flag of ['HttpOnly', 'Secure', 'SameSite=Strict', 'Path=/', `Max-Age=${30 * 86400}`]) expect(c).toContain(flag);
    expect(c.startsWith(COOKIE + '=')).toBe(true);
    expect(link.startsWith(ORIGIN + '/auth/verify?token=')).toBe(true);
  });
  it('a magic link works once only', async () => {
    const { env, link } = await signIn();
    const again = await worker.fetch(req(new URL(link).pathname + new URL(link).search), env);
    expect(again.status).toBe(400);
    expect(again.headers.get('Set-Cookie')).toBeNull();
  });
  it('rejects a bad token and a session token used as a magic link', async () => {
    const env = makeEnv();
    expect((await worker.fetch(req('/auth/verify?token=junk'), env)).status).toBe(400);
    const s = await signJwt({ purpose: 'session', sub: 'x', iat: now(), exp: now() + 60, jti: 'j' }, env.AUTH_SECRET);
    expect((await worker.fetch(req('/auth/verify?token=' + s), env)).status).toBe(400);
  });
  it('ignores a redirect parameter', async () => {
    const { env, link } = await signIn();
    const u = new URL(link);
    u.searchParams.set('next', 'https://evil.example');
    const r = await worker.fetch(req(u.pathname + u.search), env);
    expect(r.headers.get('Location') ?? '/').toBe('/');
  });
  it('DELETE /auth/session clears the cookie', async () => {
    const r = await worker.fetch(req('/auth/session', { method: 'DELETE' }), makeEnv());
    expect(r.headers.get('Set-Cookie')).toMatch(/Max-Age=0/);
  });
  it('limits magic-link mail to 5 per hour but answers the same', async () => {
    const env = makeEnv();
    const f = vi.fn(async () => new Response('{}'));
    vi.stubGlobal('fetch', f);
    for (let i = 0; i < 7; i++) {
      const r = await worker.fetch(req('/auth/request', { method: 'POST', body: '{"email":"a@b.co"}' }), env);
      expect(r.status).toBe(202);
    }
    expect(f).toHaveBeenCalledTimes(5);
  });
});

describe('save routes (12.4, 12.5)', () => {
  it('unauthenticated /save is 401 for every method', async () => {
    const env = makeEnv();
    for (const method of ['GET', 'POST', 'DELETE']) {
      expect((await worker.fetch(req('/save', { method, body: method === 'POST' ? '{}' : undefined }), env)).status).toBe(401);
    }
  });
  it('rejects a forged cookie and a magic token as session', async () => {
    const env = makeEnv();
    const magic = await signJwt({ purpose: 'magic', sub: 'a@b.co', iat: now(), exp: now() + 60, jti: 'j' }, env.AUTH_SECRET);
    expect((await worker.fetch(req('/save', { headers: { Cookie: `${COOKIE}=${magic}` } }), env)).status).toBe(401);
    const forged = await signJwt({ purpose: 'session', sub: 'x', iat: now(), exp: now() + 60 }, 'wrong');
    expect((await worker.fetch(req('/save', { headers: { Cookie: `${COOKIE}=${forged}` } }), env)).status).toBe(401);
  });
  it('writes, reads, and deletes a save', async () => {
    const { env, cookie } = await signIn();
    expect((await worker.fetch(req('/save', { headers: { Cookie: cookie } }), env)).status).toBe(404);
    expect((await worker.fetch(save(cookie, '{"seed":1}'), env)).status).toBe(200);
    expect([...env.R2.data.keys()][0]).toMatch(/^saves\/[0-9a-f-]{36}$/);
    const g = await worker.fetch(req('/save', { headers: { Cookie: cookie } }), env);
    expect(await g.text()).toBe('{"seed":1}');
    expect((await worker.fetch(req('/save', { method: 'DELETE', headers: { Cookie: cookie } }), env)).status).toBe(200);
    expect(env.R2.data.size).toBe(0);
  });
  it('stores a save with caseId as is', async () => {
    const { env, cookie } = await signIn();
    const body = '{"seed":0,"caseId":"night-desk"}';
    expect((await worker.fetch(save(cookie, body), env)).status).toBe(200);
    expect(await (await worker.fetch(req('/save', { headers: { Cookie: cookie } }), env)).text()).toBe(body);
  });
  it('rejects bodies over 64 KB (declared and streamed), non-JSON and wrong type', async () => {
    const { env, cookie } = await signIn();
    const big = JSON.stringify({ a: 'x'.repeat(MAX_SAVE_BYTES) });
    expect((await worker.fetch(save(cookie, big), env)).status).toBe(413);
    const exact = JSON.stringify({ a: 'x'.repeat(MAX_SAVE_BYTES - 8) });
    expect(exact.length).toBe(MAX_SAVE_BYTES);
    expect((await worker.fetch(save(cookie, exact), env)).status).toBe(200);
    const stream = new ReadableStream({ start(c) { c.enqueue(new TextEncoder().encode('{"a":"' + 'x'.repeat(MAX_SAVE_BYTES))); c.close(); } });
    const r = await worker.fetch(
      new Request(ORIGIN + '/save', { method: 'POST', body: stream, duplex: 'half', headers: { Cookie: cookie, 'Content-Type': 'application/json' } } as RequestInit),
      env,
    );
    expect(r.status).toBe(413);
    expect((await worker.fetch(save(cookie, 'nope'), env)).status).toBe(400);
    expect((await worker.fetch(save(cookie, '[1]'), env)).status).toBe(400);
    expect((await worker.fetch(save(cookie, '{}', { headers: { Cookie: cookie, 'Content-Type': 'text/plain' } }), env)).status).toBe(415);
  });
  it('returns 429 after 10 POSTs in one hour slot, and the blob is not rewritten', async () => {
    const { env, cookie } = await signIn();
    for (let i = 0; i < 10; i++) expect((await worker.fetch(save(cookie, `{"n":${i}}`), env)).status).toBe(200);
    const r = await worker.fetch(save(cookie, '{"n":99}'), env);
    expect(r.status).toBe(429);
    expect([...env.R2.data.values()][0]!.body).toBe('{"n":9}');
  });
  it('refuses a cross-origin write', async () => {
    const { env, cookie } = await signIn();
    const r = await worker.fetch(save(cookie, '{}', { headers: { Cookie: cookie, 'Content-Type': 'application/json', Origin: 'https://evil.example' } }), env);
    expect(r.status).toBe(403);
  });
  it('DELETE /auth removes the KV records and the R2 blob, and kills the session', async () => {
    const { env, cookie } = await signIn();
    await worker.fetch(save(cookie, '{"seed":1}'), env);
    expect(env.R2.data.size).toBe(1);
    expect([...env.KV.data.keys()].some((k) => k.startsWith('account:'))).toBe(true);
    expect([...env.KV.data.keys()].some((k) => k.startsWith('email:'))).toBe(true);
    const r = await worker.fetch(req('/auth', { method: 'DELETE', headers: { Cookie: cookie } }), env);
    expect(r.status).toBe(200);
    expect(env.R2.data.size).toBe(0);
    expect([...env.KV.data.keys()].filter((k) => /^(account|email):/.test(k))).toEqual([]);
    // the old cookie is still a valid JWT but the account is gone
    expect((await worker.fetch(req('/save', { headers: { Cookie: cookie } }), env)).status).toBe(401);
  });
  it('DELETE /auth without a session is 401 and deletes nothing', async () => {
    const env = makeEnv();
    env.R2.data.set('saves/x', { body: '{}' });
    expect((await worker.fetch(req('/auth', { method: 'DELETE' }), env)).status).toBe(401);
    expect(env.R2.data.size).toBe(1);
  });
});
