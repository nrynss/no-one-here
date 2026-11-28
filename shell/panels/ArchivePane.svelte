<script lang="ts">
  import { untrack } from 'svelte';
  import { highlightHtml } from './archive/highlight';
  import { buildSrcdoc } from './archive/sanitize';
  import {
    DEFAULT_ASSET_BASE,
    canBack,
    canForward,
    emptyHistory,
    fictionToAsset,
    goBack,
    goForward,
    normaliseFictionUrl,
    pushUrl,
    type NavHistory,
  } from './archive/urls';

  interface NavRequest {
    /** Change the id to trigger a navigation to the same URL again. */
    id: number;
    url: string;
    /** Show the NEW FILE RECEIVED banner (fragment delivery). */
    announce?: boolean;
  }

  interface Props {
    /** In-fiction page shown first. */
    startUrl?: string;
    /** External navigation request (core-authorised fragment, inbox attachment [VIEW]). */
    request?: NavRequest | null;
    /** Same-origin path prefix the in-fiction pages are served from. */
    assetBase?: string;
    /** Loads the raw HTML for an asset path. Default: same-origin fetch of that path. */
    fetchPage?: (assetPath: string) => Promise<string>;
    onnavigate?: (url: string) => void;
    bannerMs?: number;
  }

  let {
    startUrl = 'http://archive.thehum.invalid/index.html',
    request = null,
    assetBase = DEFAULT_ASSET_BASE,
    fetchPage,
    onnavigate,
    bannerMs = 3000,
  }: Props = $props();

  async function defaultFetch(assetPath: string): Promise<string> {
    const res = await fetch(assetPath, { credentials: 'omit', redirect: 'error' });
    if (!res.ok) throw new Error(String(res.status));
    // A missing file can come back as the app shell with status 200 (SPA fallback): treat that as not found.
    if (!/^text\/html\b/i.test(res.headers.get('content-type') ?? '')) throw new Error('not html');
    const text = await res.text();
    if (text.includes('<div id="app">')) throw new Error('app shell');
    return text;
  }

  let history = $state<NavHistory>(emptyHistory);
  let html = $state('');
  let status = $state<'loading' | 'ready' | 'missing'>('loading');
  let viewSource = $state(false);
  let banner = $state(false);

  let seq = 0;
  let bannerTimer: ReturnType<typeof setTimeout> | undefined;
  let lastRequestId: number | undefined;
  let started = false;

  const current = $derived(history.entries[history.index] ?? '');
  const segments = $derived(highlightHtml(html));
  const srcdoc = $derived(status === 'ready' ? buildSrcdoc(html, { pageUrl: current, assetBase }) : '');

  async function load(url: string) {
    const mine = ++seq;
    status = 'loading';
    const assetPath = fictionToAsset(url, assetBase);
    try {
      if (!assetPath) throw new Error('not in fiction');
      const text = await (fetchPage ?? defaultFetch)(assetPath);
      if (mine !== seq) return;
      html = text;
      status = 'ready';
    } catch {
      if (mine !== seq) return;
      html = '';
      status = 'missing';
    }
  }

  function showBanner() {
    clearTimeout(bannerTimer);
    banner = true;
    bannerTimer = setTimeout(() => (banner = false), bannerMs);
  }

  function navigate(raw: string, announce = false) {
    // Links stay inside the fiction: anything that is not an in-fiction URL is ignored.
    const url = normaliseFictionUrl(raw, current || undefined);
    if (!url) {
      // A bad start URL must not leave the pane on "Connecting"; later bad links are ignored.
      if (!current) status = 'missing';
      return;
    }
    history = pushUrl(history, url);
    onnavigate?.(url);
    if (announce) showBanner();
    void load(url);
  }

  function back() {
    if (!canBack(history)) return;
    history = goBack(history);
    void load(current);
  }
  function forward() {
    if (!canForward(history)) return;
    history = goForward(history);
    void load(current);
  }

  $effect(() => {
    if (started) return;
    started = true;
    untrack(() => navigate(startUrl));
    return () => clearTimeout(bannerTimer);
  });

  $effect(() => {
    const r = request;
    if (!r || r.id === lastRequestId) return;
    lastRequestId = r.id;
    untrack(() => navigate(r.url, r.announce ?? false));
  });

  function onFrameLoad(e: Event) {
    const doc = (e.currentTarget as HTMLIFrameElement).contentDocument;
    const follow = (ev: Event) => {
      const a = (ev.target as Element | null)?.closest?.('a');
      ev.preventDefault();
      const target = a?.getAttribute('data-fiction-href');
      if (target) navigate(target);
    };
    doc?.addEventListener('click', follow);
    doc?.addEventListener('keydown', (ev) => {
      if ((ev as KeyboardEvent).key === 'Enter') follow(ev);
    });
  }
</script>

<section class="archive" aria-label="ARCHIVE">
  <div class="chrome">
    <button type="button" class="nav" class:dim={!canBack(history)} disabled={!canBack(history)} aria-label="Back" onclick={back}>◄</button>
    <button type="button" class="nav" class:dim={!canForward(history)} disabled={!canForward(history)} aria-label="Forward" onclick={forward}>►</button>
    <div class="url" data-testid="url-bar" role="textbox" aria-readonly="true" aria-label="Address">{current}</div>
    <button type="button" class="nav src" onclick={() => (viewSource = !viewSource)}>{viewSource ? '[RENDERED]' : '[SRC]'}</button>
  </div>

  {#if banner}
    <div class="banner" role="status">NEW FILE RECEIVED</div>
  {/if}

  <div class="body">
    {#if status === 'loading'}
      <p class="note">Connecting to {current}…</p>
    {:else if status === 'missing'}
      <div class="note">
        <p>404 — FILE NOT FOUND</p>
        <p>The requested document is not in the archive.</p>
      </div>
    {:else if viewSource}
      <pre class="source" data-testid="source">{#each segments as seg, i (i)}<span class={seg.kind}>{seg.text}</span>{/each}</pre>
    {:else}
      <iframe class="page" title="Archive page" sandbox="allow-same-origin" {srcdoc} onload={onFrameLoad}></iframe>
    {/if}
  </div>
</section>

<style>
  .archive {
    display: flex;
    flex-direction: column;
    height: 100%;
    min-height: 0;
    background: var(--panel-bg);
    color: var(--text);
    border: 1px solid var(--panel-edge);
    font-family: 'Courier New', 'Courier', monospace;
  }
  .chrome {
    display: flex;
    align-items: stretch;
    gap: 4px;
    padding: 3px;
    border-bottom: 1px solid var(--panel-edge);
  }
  .nav {
    background: var(--panel-bg);
    color: var(--text);
    border: 1px solid;
    border-color: var(--bevel-hi) var(--bevel-lo) var(--bevel-lo) var(--bevel-hi);
    border-radius: 0;
    font-family: 'Courier New', 'Courier', monospace;
    font-size: 11px;
    padding: 0 6px;
    cursor: pointer;
  }
  .nav.dim,
  .nav:disabled {
    color: var(--text-dim);
    cursor: default;
  }
  .url {
    flex: 1;
    min-width: 0;
    overflow: hidden;
    white-space: nowrap;
    text-overflow: ellipsis;
    background: var(--bg);
    color: var(--text);
    border: 1px solid;
    border-color: var(--bevel-lo) var(--bevel-hi) var(--bevel-hi) var(--bevel-lo);
    font-size: 11px;
    line-height: 18px;
    padding: 0 4px;
    user-select: text;
  }
  .banner {
    height: 20px;
    line-height: 20px;
    box-sizing: border-box;
    border: 1px solid var(--verified);
    color: var(--verified);
    font-size: 11px;
    padding: 0 6px;
  }
  .body {
    flex: 1;
    min-height: 0;
    display: flex;
    flex-direction: column;
    background: var(--bg);
  }
  .page {
    flex: 1;
    width: 100%;
    border: 0;
    background: #ffffff;
  }
  .source {
    flex: 1;
    margin: 0;
    overflow: auto;
    padding: 4px;
    background: var(--bg);
    color: var(--text);
    font-family: 'Courier New', 'Courier', monospace;
    font-size: 11px;
    white-space: pre-wrap;
    word-break: break-all;
  }
  .source .tag {
    color: var(--accent);
  }
  .source .value {
    color: var(--verified);
  }
  .source .comment {
    color: var(--text-dim);
  }
  .note {
    padding: 8px;
    font-size: 12px;
    color: var(--text-dim);
  }
</style>
