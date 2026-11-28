import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flushSync, mount, unmount } from 'svelte';
import ReadingBackground from './ReadingBackground.svelte';
import { reactiveProps } from '../panels/dialer/props.svelte';
import {
  DOSSIER_CONTACTS,
  DOSSIER_EMAILS,
  DOSSIER_LOGS,
  DOWNLOAD_HTML,
  FORUM_HTML,
  fetchDossierPage,
} from './dossier';
import { filterToken } from '../../core/filter';

const allText = (): string[] => [
  FORUM_HTML.replace(/<style>[\s\S]*?<\/style>/, ''),
  DOWNLOAD_HTML.replace(/<style>[\s\S]*?<\/style>/, ''),
  ...DOSSIER_EMAILS.flatMap((e) => [e.from, e.to ?? '', e.subject, e.body, e.date]),
  ...DOSSIER_CONTACTS.map((c) => c.lastSeen ?? ''),
  ...Object.values(DOSSIER_LOGS).flatMap((l) => l.map((x) => x.text)),
];

describe('dossier content', () => {
  it('contains all four documents', () => {
    expect(FORUM_HTML).toContain('anyone still have the client');
    expect(DOSSIER_EMAILS.map((e) => e.subject)).toEqual([
      'Studio Closure - Overtone Interactive',
      'THE HUM - PRESS KIT',
    ]);
    expect(Object.keys(DOSSIER_LOGS).sort()).toEqual(['m0xie', 'spectre', 'torch042']);
  });

  it('every chat log stops mid-sentence', () => {
    for (const log of Object.values(DOSSIER_LOGS)) {
      expect(log[log.length - 1].text).not.toMatch(/[.!?"]$/);
    }
  });

  it('shows every community handle offline with a 2002 timestamp', () => {
    expect(DOSSIER_CONTACTS.length).toBeGreaterThan(0);
    for (const c of DOSSIER_CONTACTS) {
      expect(c.online).toBe(false);
      expect(c.lastSeen).toMatch(/\b2002\b/);
    }
  });

  it('is untouched by the contact-string filter', () => {
    for (const t of allText()) expect(filterToken(t, [])).toBe(t);
  });

  it('holds no case fragment, relay code or digit run', () => {
    for (const t of allText()) {
      expect(t).not.toMatch(/\b(086|971|314)\b/);
      expect(t).not.toMatch(/\d{3}[-\s.]\d{3}/);
    }
  });

  it('uses only .invalid addresses', () => {
    for (const t of allText()) {
      for (const m of t.matchAll(/[\w.-]+@([\w.-]+)/g)) expect(m[1]).toMatch(/\.invalid$/);
      for (const m of t.matchAll(/https?:\/\/([\w.-]+)/g)) expect(m[1]).toMatch(/\.invalid$/);
    }
  });

  it('serves its two pages and 404s the rest', async () => {
    await expect(fetchDossierPage('/artefacts/wakefield/forum-thread-0417.html')).resolves.toBe(FORUM_HTML);
    await expect(fetchDossierPage('/artefacts/nope.html')).rejects.toThrow('404');
  });
});

describe('ReadingBackground', () => {
  let cmp: ReturnType<typeof mount> | undefined;
  let reduce = false;

  beforeEach(() => {
    vi.useFakeTimers();
    reduce = false;
    vi.stubGlobal('matchMedia', (q: string) => ({ matches: reduce && q.includes('reduce'), media: q }));
  });
  afterEach(() => {
    if (cmp) unmount(cmp);
    cmp = undefined;
    document.body.innerHTML = '';
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  const root = () => document.body.querySelector('[data-testid=reading-background]');
  const show = (props: Record<string, unknown> = {}) => {
    cmp = mount(ReadingBackground, { target: document.body, props });
    flushSync();
  };

  it('renders the dossier in the three panels while workers load', () => {
    show();
    expect(root()).not.toBeNull();
    expect(document.body.querySelector('.presence')?.textContent).toContain('last seen 14 Mar 2002');
    expect(document.body.querySelector('[data-testid=email-body]')?.textContent).toContain('Studio Closure');
    expect(document.body.querySelector('.input-row')).toBeNull();
    expect(document.body.querySelector('.reading')?.classList.contains('fading')).toBe(false);
  });

  it('fades then unmounts once ready, calling onfaded once', async () => {
    const onfaded = vi.fn();
    const props = reactiveProps({ ready: false, fadeMs: 500, onfaded });
    show(props);
    props.ready = true;
    flushSync();
    expect(root()?.classList.contains('fading')).toBe(true);
    expect(onfaded).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(501);
    flushSync();
    expect(root()).toBeNull();
    expect(onfaded).toHaveBeenCalledTimes(1);
  });

  it('under prefers-reduced-motion removes itself at once, with no fade', () => {
    reduce = true;
    const onfaded = vi.fn();
    show({ ready: true, onfaded });
    expect(root()).toBeNull();
    expect(onfaded).toHaveBeenCalledTimes(1);
  });
});
