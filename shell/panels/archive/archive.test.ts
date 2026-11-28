import { describe, expect, it } from 'vitest';
import { highlightHtml } from './highlight';
import { buildSrcdoc, sanitizeHtml } from './sanitize';
import { canBack, canForward, emptyHistory, fictionToAsset, goBack, isAssetPath, normaliseFictionUrl, pushUrl } from './urls';

const page = 'http://archive.thehum.invalid/logs/a.html';
const clean = (h: string) => sanitizeHtml(h, { pageUrl: page });

describe('urls', () => {
  it('accepts only .invalid hosts', () => {
    expect(normaliseFictionUrl('http://archive.thehum.invalid/x.html#top')).toBe('http://archive.thehum.invalid/x.html');
    expect(normaliseFictionUrl('b.html', page)).toBe('http://archive.thehum.invalid/logs/b.html');
    for (const bad of ['https://example.com/', 'javascript:alert(1)', 'data:text/html,x', '//evil.test/', 'http://a.invalid.evil.com/', 'http://u:p@a.invalid/']) {
      expect(normaliseFictionUrl(bad, page)).toBeNull();
    }
  });
  it('maps to the asset base and never escapes it', () => {
    expect(fictionToAsset('http://archive.thehum.invalid/logs/a.html')).toBe('/artefacts/logs/a.html');
    expect(fictionToAsset('http://archive.thehum.invalid/')).toBe('/artefacts/index.html');
    expect(fictionToAsset('http://archive.thehum.invalid/../../etc/passwd')).toBe('/artefacts/etc/passwd');
    expect(fictionToAsset('http://evil.test/x')).toBeNull();
    expect(isAssetPath('/artefacts/fax/1.png')).toBe(true);
    expect(isAssetPath('/artefacts/../secret')).toBe(false);
    expect(isAssetPath('https://evil.test/artefacts/x')).toBe(false);
    expect(isAssetPath('/other/x.png')).toBe(false);
    for (const p of ['%2e%2e', '%2E%2e', '.%2E', '%2e', '%2E%2E'])
      expect(isAssetPath(`/artefacts/${p}/private.png`)).toBe(false);
    expect(isAssetPath('/artefacts/a.b/x.png')).toBe(true);
  });
  it('history truncates forward entries', () => {
    let h = pushUrl(pushUrl(pushUrl(emptyHistory, 'a'), 'b'), 'c');
    h = goBack(goBack(h));
    expect([canBack(h), canForward(h)]).toEqual([false, true]);
    h = pushUrl(h, 'd');
    expect(h.entries).toEqual(['a', 'd']);
    expect(pushUrl(h, 'd')).toBe(h);
  });
});

describe('sanitizeHtml', () => {
  it('removes scripts, handlers, forms, frames and meta refresh', () => {
    const out = clean(
      '<p onclick="x()" onmouseover=x>hi</p><script>alert(1)</script><iframe src="http://x.test"></iframe><form action="http://x.test"><input></form><meta http-equiv="refresh" content="0;url=http://x.test"><base href="http://x.test/"><link rel="stylesheet" href="http://x.test/a.css"><object data="x"></object><svg onload=x()></svg>',
    );
    expect(out).toContain('<p>hi</p>');
    expect(out).not.toMatch(/script|iframe|form|meta|base|link|object|svg|onclick|onmouseover|alert|x\.test/i);
  });
  it('rewrites links: in-fiction kept as data attribute, others dead, no href ever', () => {
    const out = clean('<a href="b.html">in</a><a href="https://example.com/">out</a><a href="javascript:alert(1)">js</a><a href="#x">frag</a>');
    expect(out).not.toMatch(/\shref=/);
    expect(out).toContain('data-fiction-href="http://archive.thehum.invalid/logs/b.html"');
    expect(out).not.toContain('example.com');
    expect(out).not.toContain('javascript');
  });
  it('gives vetted links focusable link semantics and none to rejected ones', () => {
    const out = clean('<a href="b.html">ok</a><a href="https://example.com/">no</a>');
    expect(out).toContain('tabindex="0"');
    expect(out.match(/tabindex/g)).toHaveLength(1);
    expect(out).toContain('role="link"');
  });
  it('cannot be tricked by planted data-fiction-href or data-safe-src', () => {
    const out = clean('<a href="https://example.com/" data-fiction-href="http://x.test/">a</a><img src="http://x.test/p.png" data-safe-src="http://x.test/p.png">');
    expect(out).not.toContain('x.test');
    expect(out).not.toContain('example.com');
  });
  it('keeps only asset-base or inline-image sources', () => {
    const out = clean(
      '<img src="pic.png"><img src="http://x.test/p.png"><img src="//x.test/p.png"><img src="data:image/png;base64,AAAA"><img src="data:image/svg+xml;base64,AAAA"><img src="http://other.thehum.invalid/q.gif">',
    );
    expect(out).toContain('src="/artefacts/logs/pic.png"');
    expect(out).toContain('src="data:image/png;base64,AAAA"');
    expect(out).toContain('src="/artefacts/q.gif"');
    expect(out).not.toContain('x.test');
    expect(out).not.toContain('svg');
  });
  it('neutralises css fetches', () => {
    const out = clean('<style>@import url(http://x.test/a.css); p{background:url(http://x.test/b.png)}</style><p style="background:url(http://x.test/c.png);color:red">t</p><table background="http://x.test/d.png"></table>');
    expect(out).not.toContain('x.test');
    expect(out).toContain('color:red');
  });
  it('keeps data attributes and styling, drops comments', () => {
    const out = clean('<table bgcolor="#000"><tr><td data-clue="7">x</td></tr></table><!-- secret -->');
    expect(out).toContain('data-clue="7"');
    expect(out).toContain('bgcolor');
    expect(out).not.toContain('secret');
  });
  it('wraps output with a no-network CSP', () => {
    const doc = buildSrcdoc('<p>x</p>', { pageUrl: page });
    expect(doc).toContain("default-src 'none'");
    expect(doc).not.toMatch(/script-src|connect-src/);
  });
});

describe('highlightHtml', () => {
  it('splits tags, attribute values, comments and text', () => {
    const segs = highlightHtml('<p class="a">hi</p><!-- c -->');
    expect(segs).toEqual([
      { kind: 'tag', text: '<p class=' },
      { kind: 'value', text: '"a"' },
      { kind: 'tag', text: '>' },
      { kind: 'text', text: 'hi' },
      { kind: 'tag', text: '</p>' },
      { kind: 'comment', text: '<!-- c -->' },
    ]);
  });
  it('round-trips any input', () => {
    const src = '<a href=\'x\'>a < b <!-- unterminated';
    expect(highlightHtml(src).map((s) => s.text).join('')).toBe(src);
  });
});
