import { fictionToAsset, normaliseFictionUrl, isAssetPath, DEFAULT_ASSET_BASE } from './urls';

/**
 * Allow-list sanitiser for in-fiction HTML. Anything not listed is dropped (tags with their
 * contents for the dangerous ones, unwrapped otherwise). Links are rewritten to absolute
 * in-fiction URLs or removed; images may only come from the asset base or small inline data URIs.
 * The result is further locked down by a CSP and a script-less sandboxed iframe (ArchivePane).
 */

const ALLOWED_TAGS = new Set([
  'a', 'abbr', 'b', 'blockquote', 'br', 'caption', 'center', 'cite', 'code', 'col', 'colgroup',
  'dd', 'div', 'dl', 'dt', 'em', 'font', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'hr', 'i', 'img',
  'li', 'marquee', 'ol', 'p', 'pre', 'q', 's', 'small', 'span', 'strike', 'strong', 'sub', 'sup',
  'table', 'tbody', 'td', 'tfoot', 'th', 'thead', 'title', 'tr', 'tt', 'u', 'ul', 'body', 'html',
  'head', 'style',
]);
/** Dropped together with their content. */
const DROP_WITH_CONTENT = new Set([
  'script', 'iframe', 'frame', 'frameset', 'object', 'embed', 'applet', 'noscript', 'template',
  'svg', 'math', 'form', 'textarea', 'select', 'button', 'audio', 'video', 'link', 'meta', 'base',
]);
const ALLOWED_ATTRS = new Set([
  'align', 'alt', 'bgcolor', 'border', 'cellpadding', 'cellspacing', 'class', 'color', 'colspan',
  'face', 'height', 'hspace', 'id', 'rowspan', 'size', 'style', 'text', 'title', 'valign',
  'vspace', 'width', 'nowrap', 'link', 'vlink', 'alink', 'background',
]);
/** `data-*` attributes survive: they are puzzle surface in view-source and harmless when rendered. */

const SAFE_DATA_IMG = /^data:image\/(png|gif|jpeg);base64,[a-z0-9+/=]+$/i;

/** Strip anything in inline/stylesheet CSS that can fetch or execute. */
export function cleanCss(css: string): string {
  return css
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/@import[^;]*;?/gi, '')
    .replace(/@font-face\s*\{[^}]*\}/gi, '')
    .replace(/url\s*\([^)]*\)/gi, 'none')
    .replace(/expression\s*\([^)]*\)/gi, 'none')
    .replace(/-moz-binding\s*:[^;}]*/gi, '')
    .replace(/behavior\s*:[^;}]*/gi, '')
    .replace(/javascript\s*:/gi, '');
}

export interface SanitizeOptions {
  /** In-fiction URL of the page being rendered; relative links resolve against it. */
  pageUrl: string;
  assetBase?: string;
}

function rewriteImage(value: string, pageUrl: string, assetBase: string): string | null {
  const v = value.trim();
  if (SAFE_DATA_IMG.test(v)) return v;
  if (/^[a-z][a-z0-9+.-]*:/i.test(v) || v.startsWith('//')) {
    const f = normaliseFictionUrl(v);
    const asset = f && fictionToAsset(f, assetBase);
    return asset && isAssetPath(asset, assetBase) ? asset : null;
  }
  const f = normaliseFictionUrl(v, pageUrl);
  const asset = f && fictionToAsset(f, assetBase);
  return asset && isAssetPath(asset, assetBase) ? asset : null;
}

export function sanitizeHtml(html: string, opts: SanitizeOptions): string {
  const assetBase = opts.assetBase ?? DEFAULT_ASSET_BASE;
  const doc = new DOMParser().parseFromString(html, 'text/html');

  const walk = (node: Element) => {
    for (const child of Array.from(node.children)) {
      const tag = child.tagName.toLowerCase();
      if (DROP_WITH_CONTENT.has(tag)) {
        child.remove();
        continue;
      }
      if (!ALLOWED_TAGS.has(tag)) {
        walk(child);
        child.replaceWith(...Array.from(child.childNodes));
        continue;
      }
      if (tag === 'style') {
        child.textContent = cleanCss(child.textContent ?? '');
      }
      for (const attr of Array.from(child.attributes)) {
        const name = attr.name.toLowerCase();
        let keep = ALLOWED_ATTRS.has(name) || (name.startsWith('data-') && /^[a-z0-9_.:-]+$/.test(name));
        if (name === 'style') {
          child.setAttribute('style', cleanCss(attr.value));
        } else if (name === 'background') {
          keep = false;
        } else if (tag === 'a' && name === 'href') {
          keep = false;
        } else if (tag === 'img' && name === 'src') {
          keep = false;
        }
        if (!keep && name !== 'style') child.removeAttribute(attr.name);
      }
      walk(child);
    }
  };

  // Rewrite href/src before the attribute allow-list drops them: read from the original first.
  for (const a of Array.from(doc.querySelectorAll('a'))) {
    const raw = a.getAttribute('href') ?? '';
    const target = raw.startsWith('#') ? null : normaliseFictionUrl(raw, opts.pageUrl);
    a.setAttribute('data-fiction-href', target ?? '');
  }
  for (const img of Array.from(doc.querySelectorAll('img'))) {
    const src = rewriteImage(img.getAttribute('src') ?? '', opts.pageUrl, assetBase);
    if (src) img.setAttribute('data-safe-src', src);
    else img.removeAttribute('data-safe-src');
  }

  const comments = doc.createTreeWalker(doc, NodeFilter.SHOW_COMMENT);
  const found: Node[] = [];
  while (comments.nextNode()) found.push(comments.currentNode);
  found.forEach((c) => c.parentNode?.removeChild(c));

  const root = doc.documentElement;
  walk(root);

  // Second pass: install the vetted values. `href` is never set: clicks are handled by
  // ArchivePane from data-fiction-href, so nothing in the iframe can navigate on its own.
  for (const img of Array.from(doc.querySelectorAll('img'))) {
    const safe = img.getAttribute('data-safe-src');
    img.removeAttribute('data-safe-src');
    if (safe) img.setAttribute('src', safe);
    else img.remove();
  }
  for (const a of Array.from(doc.querySelectorAll('a'))) {
    if (a.getAttribute('data-fiction-href')) {
      // Focusable link semantics; ArchivePane activates it on click and Enter.
      a.setAttribute('tabindex', '0');
      a.setAttribute('role', 'link');
    } else {
      a.removeAttribute('data-fiction-href');
    }
  }

  return doc.body ? doc.head.innerHTML + doc.body.innerHTML : '';
}

/** Full srcdoc: sanitised content wrapped with a restrictive CSP. */
export function buildSrcdoc(html: string, opts: SanitizeOptions): string {
  const csp = "default-src 'none'; img-src 'self' data:; style-src 'unsafe-inline'";
  const sanitized = sanitizeHtml(html, opts);
  return `<!doctype html><html><head><meta http-equiv="Content-Security-Policy" content="${csp}"><meta charset="utf-8"><style>html{background:#c0c0c0}body{overflow-wrap:anywhere}pre{white-space:pre-wrap}a[data-fiction-href]{color:#00e;text-decoration:underline;cursor:pointer}</style></head><body>${sanitized}</body></html>`;
}
