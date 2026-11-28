/**
 * In-fiction URL handling. Every address the player sees ends in `.invalid` (a TLD that can never
 * resolve). The only real fetches are to `<assetBase><path>`, same-origin, derived from that path.
 */

export const DEFAULT_ASSET_BASE = '/artefacts/';

/** Parse an in-fiction URL against an optional base. Returns null when it is not in the fiction. */
export function parseFictionUrl(raw: string, base?: string): URL | null {
  let u: URL;
  try {
    u = new URL(raw, base);
  } catch {
    return null;
  }
  if (u.protocol !== 'http:' && u.protocol !== 'https:') return null;
  if (u.username || u.password) return null;
  if (!u.hostname.endsWith('.invalid')) return null;
  return u;
}

/** Normalised in-fiction URL string (fragment dropped), or null. */
export function normaliseFictionUrl(raw: string, base?: string): string | null {
  const u = parseFictionUrl(raw, base);
  if (!u) return null;
  u.hash = '';
  return u.href;
}

/** Map an in-fiction URL to the asset path it is served from. Null when not an in-fiction URL. */
export function fictionToAsset(fictionUrl: string, assetBase = DEFAULT_ASSET_BASE): string | null {
  const u = parseFictionUrl(fictionUrl);
  if (!u) return null;
  const path = u.pathname === '/' || u.pathname === '' ? '/index.html' : u.pathname;
  return assetBase.replace(/\/+$/, '') + path;
}

/** True when `url` is a same-origin path under the asset base (used for fax images). */
export function isAssetPath(url: string, assetBase = DEFAULT_ASSET_BASE): boolean {
  if (!url.startsWith(assetBase)) return false;
  if (url.includes('//', assetBase.length) || url.includes('\\')) return false;
  return !url.split(/[?#]/)[0].split('/').some((seg) => /^(\.|%2e){1,2}$/i.test(seg));
}

/** Back/forward history, immutable. */
export interface NavHistory {
  entries: string[];
  index: number;
}

export const emptyHistory: NavHistory = { entries: [], index: -1 };

export function pushUrl(h: NavHistory, url: string): NavHistory {
  if (h.entries[h.index] === url) return h;
  return { entries: [...h.entries.slice(0, h.index + 1), url], index: h.index + 1 };
}
export const canBack = (h: NavHistory) => h.index > 0;
export const canForward = (h: NavHistory) => h.index < h.entries.length - 1;
export const goBack = (h: NavHistory): NavHistory => (canBack(h) ? { ...h, index: h.index - 1 } : h);
export const goForward = (h: NavHistory): NavHistory => (canForward(h) ? { ...h, index: h.index + 1 } : h);
