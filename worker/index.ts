import { handleAuth, handleSave } from './account.js';
import type { Env } from './env.js';

const IMMUTABLE = 'public, max-age=31536000, immutable';

const TYPES: Record<string, string> = {
  json: 'application/json',
  onnx: 'application/octet-stream',
  onnx_data: 'application/octet-stream',
  bin: 'application/octet-stream',
  wasm: 'application/wasm',
  mjs: 'text/javascript',
  js: 'text/javascript',
  html: 'text/html; charset=utf-8',
  txt: 'text/plain; charset=utf-8',
  mp3: 'audio/mpeg',
  png: 'image/png',
  jpg: 'image/jpeg',
};

/** Returns a safe R2 key for a request path, or null. Rejects traversal and odd bytes. */
export function r2KeyFor(pathname: string): string | null {
  let decoded: string;
  try {
    decoded = decodeURIComponent(pathname);
  } catch {
    return null;
  }
  const key = decoded.slice(1);
  if (!/^(models|artefacts)\/[^\0\\]+$/.test(key)) return null;
  if (key.includes('//') || key.endsWith('/')) return null;
  if (key.split('/').some((seg) => seg === '.' || seg === '..' || seg === '')) return null;
  return key;
}

function typeFor(key: string, stored?: string): string {
  if (stored) return stored;
  const name = key.slice(key.lastIndexOf('/') + 1);
  const ext = name.includes('.') ? name.slice(name.lastIndexOf('.') + 1).toLowerCase() : '';
  return TYPES[ext] ?? 'application/octet-stream';
}

async function serveR2(request: Request, env: Env, pathname: string): Promise<Response> {
  if (request.method !== 'GET' && request.method !== 'HEAD') {
    return new Response('Method not allowed', { status: 405, headers: { Allow: 'GET, HEAD' } });
  }
  const key = r2KeyFor(pathname);
  if (!key) return new Response('Not found', { status: 404 });
  const obj = await env.R2.get(key);
  if (!obj) return new Response('Not found', { status: 404 });
  const headers = new Headers({
    'Content-Type': typeFor(key, obj.httpMetadata?.contentType),
    'Cache-Control': IMMUTABLE,
    'X-Content-Type-Options': 'nosniff',
  });
  if (obj.httpEtag) headers.set('ETag', obj.httpEtag);
  if (obj.size !== undefined) headers.set('Content-Length', String(obj.size));
  return new Response(request.method === 'HEAD' ? null : obj.body, { headers });
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    const p = url.pathname;

    // Account routes (opt-in only). Exact match or sub-path, so /authors is not caught.
    if (p === '/auth' || p.startsWith('/auth/')) return handleAuth(request, env);
    if (p === '/save') return handleSave(request, env);

    if (p.startsWith('/models/') || p.startsWith('/artefacts/')) return serveR2(request, env, p);

    // SPA shell. not_found_handling = "single-page-application" turns 404 into index.html.
    return env.ASSETS.fetch(request);
  },
};
