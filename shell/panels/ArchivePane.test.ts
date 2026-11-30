import { flushSync, mount, unmount } from 'svelte';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import ArchivePane from './ArchivePane.svelte';
import { reactiveProps } from './dialer/props.svelte';

const PAGES: Record<string, string> = {
  '/artefacts/index.html': '<h1>Index</h1><a href="logs/a.html">a</a><script>window.x=1</script>',
  '/artefacts/logs/a.html': '<p onclick="x()">A</p><!-- hidden clue: 7 --><img src="http://evil.test/p.png">',
  '/artefacts/logs/b.html': '<p>B</p>',
};
let cmp: ReturnType<typeof mount> | undefined;
let fetchPage: ReturnType<typeof vi.fn>;

beforeEach(() => {
  fetchPage = vi.fn(async (p: string) => {
    if (!(p in PAGES)) throw new Error('404');
    return PAGES[p];
  });
});
afterEach(() => {
  if (cmp) unmount(cmp);
  cmp = undefined;
  document.body.innerHTML = '';
  vi.useRealTimers();
});

const settle = async () => {
  await vi.waitFor(() => expect(document.body.querySelector('.note')?.textContent ?? '').not.toContain('Connecting'));
  flushSync();
};
const render = async (props: Record<string, unknown> = {}) => {
  cmp = mount(ArchivePane, { target: document.body, props: { fetchPage, ...props } });
  flushSync();
  await settle();
};
const url = () => document.body.querySelector('[data-testid=url-bar]')!.textContent;
const btn = (label: string) => document.body.querySelector<HTMLButtonElement>(`[aria-label=${label}]`)!;
const frame = () => document.body.querySelector('iframe');

describe('ArchivePane', () => {
  it('renders the start page in a script-less sandboxed iframe from sanitised HTML', async () => {
    await render();
    expect(url()).toBe('http://archive.thehum.invalid/index.html');
    expect(fetchPage).toHaveBeenCalledWith('/artefacts/index.html');
    const f = frame()!;
    expect(f.getAttribute('sandbox')).toBe('allow-same-origin');
    const doc = f.getAttribute('srcdoc')!;
    expect(doc).toContain('<h1>Index</h1>');
    expect(doc).not.toMatch(/<script|window\.x/);
    expect(doc).toContain("default-src 'none'");
  });

  it('shows the missing state, not Connecting, when the start URL is not in the fiction', async () => {
    cmp = mount(ArchivePane, { target: document.body, props: { fetchPage, startUrl: 'https://example.com/' } });
    flushSync();
    await vi.waitFor(() => expect(document.body.textContent).toContain('404'));
    expect(document.body.textContent).not.toContain('Connecting');
    expect(fetchPage).not.toHaveBeenCalled();
  });

  it('follows a vetted link with the Enter key', async () => {
    await render();
    const f = frame()!;
    f.dispatchEvent(new Event('load'));
    const doc = f.contentDocument!;
    const link = doc.createElement('a');
    link.setAttribute('data-fiction-href', 'http://archive.thehum.invalid/logs/b.html');
    doc.body.append(link);
    link.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    flushSync();
    await settle();
    expect(url()).toBe('http://archive.thehum.invalid/logs/b.html');
  });

  it('only fetches under the asset base', async () => {
    await render({ assetBase: '/artefacts/' });
    for (const [p] of fetchPage.mock.calls) expect(p.startsWith('/artefacts/')).toBe(true);
  });

  it('navigates in-fiction links, ignores outside ones, supports back and forward', async () => {
    await render();
    const f = frame()!;
    f.dispatchEvent(new Event('load'));
    const doc = f.contentDocument!;
    const outside = doc.createElement('a');
    outside.setAttribute('data-fiction-href', 'https://example.com/');
    doc.body.append(outside);
    outside.click();
    expect(url()).toBe('http://archive.thehum.invalid/index.html');
    expect(fetchPage).toHaveBeenCalledTimes(1);

    // The sanitiser's own output for the link on the index page.
    const srcdoc = f.getAttribute('srcdoc')!;
    const m = /data-fiction-href="([^"]+)"/.exec(srcdoc)!;
    const link = doc.createElement('a');
    link.setAttribute('data-fiction-href', m[1]);
    doc.body.append(link);
    link.click();
    flushSync();
    await settle();
    expect(url()).toBe('http://archive.thehum.invalid/logs/a.html');
    expect(btn('Back').disabled).toBe(false);
    expect(btn('Forward').disabled).toBe(true);

    btn('Back').click();
    flushSync();
    await settle();
    expect(url()).toBe('http://archive.thehum.invalid/index.html');
    expect(btn('Forward').disabled).toBe(false);
    btn('Forward').click();
    flushSync();
    await settle();
    expect(url()).toBe('http://archive.thehum.invalid/logs/a.html');
  });

  it('toggles view-source showing the raw HTML including comments, as text', async () => {
    await render({ startUrl: 'http://archive.thehum.invalid/logs/a.html' });
    expect(frame()!.getAttribute('srcdoc')).not.toContain('hidden clue');
    const toggle = document.body.querySelector<HTMLButtonElement>('.src')!;
    expect(toggle.textContent).toBe('[VIEW SOURCE]');
    expect(toggle.title).toContain('VIEW SOURCE');
    toggle.click();
    flushSync();
    expect(toggle.textContent).toBe('[RENDERED]');
    const src = document.body.querySelector('[data-testid=source]')!;
    expect(src.textContent).toBe(PAGES['/artefacts/logs/a.html']);
    expect(src.querySelector('.comment')!.textContent).toBe('<!-- hidden clue: 7 -->');
    expect(src.querySelector('img')).toBeNull();
    expect(frame()).toBeNull();
    toggle.click();
    flushSync();
    expect(frame()).not.toBeNull();
  });

  it('shows an in-fiction 404 for missing pages and for non-fiction start URLs', async () => {
    await render({ startUrl: 'http://archive.thehum.invalid/nope.html' });
    expect(document.body.textContent).toContain('404 — FILE NOT FOUND');
    expect(document.body.textContent).not.toContain('Error');
  });

  it('navigates on request and shows NEW FILE RECEIVED for 3 s', async () => {
    const props = reactiveProps<{ request: { id: number; url: string; announce: boolean } | null }>({ request: null });
    cmp = mount(ArchivePane, { target: document.body, props: Object.assign(props, { fetchPage }) as never });
    flushSync();
    await settle();
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    props.request = { id: 1, url: 'http://archive.thehum.invalid/logs/b.html', announce: true };
    flushSync();
    expect(url()).toBe('http://archive.thehum.invalid/logs/b.html');
    expect(document.body.querySelector('.banner')!.textContent).toBe('NEW FILE RECEIVED');
    vi.advanceTimersByTime(2999);
    flushSync();
    expect(document.body.querySelector('.banner')).not.toBeNull();
    vi.advanceTimersByTime(1);
    flushSync();
    expect(document.body.querySelector('.banner')).toBeNull();
  });

  it('a request shows the rendered page even when the player left source on; own link clicks keep the mode', async () => {
    const onsource = vi.fn();
    const props = reactiveProps<{ request: { id: number; url: string } | null }>({ request: null });
    cmp = mount(ArchivePane, { target: document.body, props: Object.assign(props, { fetchPage, onsource }) as never });
    flushSync();
    await settle();
    document.body.querySelector<HTMLButtonElement>('.src')!.click();
    flushSync();
    expect(document.body.querySelector('[data-testid=source]')).not.toBeNull();
    expect(onsource).toHaveBeenLastCalledWith(true);
    props.request = { id: 1, url: 'http://archive.thehum.invalid/logs/b.html' };
    flushSync();
    await settle();
    expect(document.body.querySelector('[data-testid=source]')).toBeNull();
    expect(frame()).not.toBeNull();
    expect(onsource).toHaveBeenLastCalledWith(false);
  });

  it('a bad request does not reset the source view', async () => {
    const props = reactiveProps<{ request: { id: number; url: string } | null }>({ request: null });
    cmp = mount(ArchivePane, { target: document.body, props: Object.assign(props, { fetchPage }) as never });
    flushSync();
    await settle();
    document.body.querySelector<HTMLButtonElement>('.src')!.click();
    flushSync();
    props.request = { id: 1, url: 'https://example.com/' };
    flushSync();
    expect(document.body.querySelector('[data-testid=source]')).not.toBeNull();
  });

  it('onopened fires for a request, not for the start page', async () => {
    const onopened = vi.fn();
    const props = reactiveProps<{ request: { id: number; url: string } | null }>({ request: null });
    cmp = mount(ArchivePane, { target: document.body, props: Object.assign(props, { fetchPage, onopened }) as never });
    flushSync();
    await settle();
    expect(onopened).not.toHaveBeenCalled();
    props.request = { id: 1, url: 'http://archive.thehum.invalid/logs/b.html' };
    flushSync();
    expect(onopened).toHaveBeenCalledWith('archive', 'http://archive.thehum.invalid/logs/b.html');
  });

  it('ignores requests for URLs outside the fiction', async () => {
    const props = reactiveProps<{ request: { id: number; url: string } | null }>({ request: null });
    cmp = mount(ArchivePane, { target: document.body, props: Object.assign(props, { fetchPage }) as never });
    flushSync();
    await settle();
    props.request = { id: 1, url: 'https://example.com/' };
    flushSync();
    expect(url()).toBe('http://archive.thehum.invalid/index.html');
    expect(fetchPage).toHaveBeenCalledTimes(1);
  });

  describe('default fetch', () => {
    const shell = '<!doctype html><div id="app"></div>';
    const stub = (body: string, type: string, status = 200) =>
      vi.stubGlobal('fetch', vi.fn(async () => new Response(body, { status, headers: { 'content-type': type } })));
    afterEach(() => vi.unstubAllGlobals());
    const mountDefault = async () => {
      cmp = mount(ArchivePane, { target: document.body, props: {} });
      flushSync();
      await settle();
    };

    it('shows 404 when the SPA fallback answers 200 with the app shell', async () => {
      stub(shell, 'text/html; charset=utf-8');
      await mountDefault();
      expect(document.body.textContent).toContain('404');
      expect(frame()).toBeNull();
    });

    it('shows 404 when the content type is not html', async () => {
      stub('hello', 'image/png');
      await mountDefault();
      expect(document.body.textContent).toContain('404');
    });

    it('renders a real html page', async () => {
      stub('<h1>Real</h1>', 'text/html');
      await mountDefault();
      expect(frame()!.getAttribute('srcdoc')).toContain('<h1>Real</h1>');
    });
  });
});

describe('ArchivePane layout', () => {
  it('puts the full URL in a title, and the frame in a sized wrapper', async () => {
    await render();
    expect(document.body.querySelector('[data-testid=url-bar]')!.getAttribute('title')).toBe('http://archive.thehum.invalid/index.html');
    expect(frame()!.parentElement!.classList.contains('viewport')).toBe(true);
    expect(frame()!.getAttribute('srcdoc')).toContain('pre{white-space:pre-wrap}');
  });

  it('scales the frame with transform on a sized wrapper, never zoom, and has no white background of its own', () => {
    const src = readFileSync(join(__dirname, 'ArchivePane.svelte'), 'utf8');
    expect(src).toMatch(/transform:\s*scale\(var\(--ui-scale\)\)/);
    expect(src).toMatch(/width:\s*calc\(100% \/ var\(--ui-scale\)\)/);
    expect(src).not.toMatch(/\bzoom\s*:/);
    expect(src).not.toMatch(/#fff(fff)?\b/i);
  });
});
