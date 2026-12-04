import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { flushSync, mount, unmount } from 'svelte';
import CommsPane from './CommsPane.svelte';
import InboxPane from './InboxPane.svelte';
import HelpPanel from './HelpPanel.svelte';
import { DESK_ON_SHIFT, DESK_STATUS } from './comms/types';
import { highlightHtml } from './archive/highlight';
import { fictionToAsset, isAssetPath } from './archive/urls';
import type { EmailItem } from './inbox/types';

let cmp: ReturnType<typeof mount> | undefined;
afterEach(() => {
  if (cmp) unmount(cmp);
  cmp = undefined;
  document.body.innerHTML = '';
  vi.useRealTimers();
});

const contacts = [
  { handle: 'wren19', online: true },
  { handle: 'lowtide', online: false, lastSeen: '03:58' },
];

describe('presence blip', () => {
  it('shows the name online for the time given, then back, with no fade', () => {
    vi.useFakeTimers();
    cmp = mount(CommsPane, { target: document.body, props: { contacts } });
    const row = () => document.querySelectorAll('.presence li')[1];
    expect(row().classList.contains('online')).toBe(false);
    (cmp as unknown as { blip: (h: string, ms?: number) => void }).blip('lowtide', 1000);
    flushSync();
    expect(row().classList.contains('online')).toBe(true);
    expect(row().querySelector('.dot')?.textContent).toBe('●');
    expect(row().querySelector('.seen')).toBeNull();
    vi.advanceTimersByTime(999);
    flushSync();
    expect(row().classList.contains('online')).toBe(true);
    vi.advanceTimersByTime(1);
    flushSync();
    expect(row().classList.contains('online')).toBe(false);
    expect(row().querySelector('.dot')?.textContent).toBe('○');
  });
  it('the pane source has no fade, transition or animation', () => {
    const src = readFileSync('shell/panels/CommsPane.svelte', 'utf8');
    expect(src.slice(src.indexOf("export function blip"), src.indexOf("function nowLabel"))).not.toMatch(/transition|animation|opacity/);
    expect(src).not.toMatch(/transition:/);
  });
});

describe('desk status', () => {
  it('shows nothing by default, DESK, then DESK: 1 ON SHIFT', () => {
    cmp = mount(CommsPane, { target: document.body, props: { contacts } });
    expect(document.querySelector('[data-testid="desk-status"]')).toBeNull();
    unmount(cmp);
    for (const t of [DESK_STATUS, DESK_ON_SHIFT]) {
      document.body.innerHTML = '';
      cmp = mount(CommsPane, { target: document.body, props: { contacts, deskStatus: t } });
      expect(document.querySelector('[data-testid="desk-status"]')?.textContent).toBe(t);
      unmount(cmp);
    }
    expect(DESK_STATUS).toBe('DESK');
    expect(DESK_ON_SHIFT).toBe('DESK: 1 ON SHIFT');
    cmp = undefined;
  });
});

describe('view headers', () => {
  const mail = (headers?: string[]): EmailItem[] => [
    { id: 'm1', from: 'seat2@desk.thehum.invalid', date: 'Thu, 13 Dec 2001 01:19', subject: 'Re: shift swap', body: 'ext 305', headers },
  ];
  it('has no button when the mail has no headers (Wakefield mail)', () => {
    cmp = mount(InboxPane, { target: document.body, props: { emails: mail(), initialOpenEmailId: 'm1' } });
    expect(document.body.textContent).not.toContain('VIEW HEADERS');
  });
  it('shows the headers only after the button, and tells the parent', () => {
    const asked: string[] = [];
    const headers = ['X-Desk-Ext: 158', 'Received: from desk by relay', 'Received: from seat-2 by desk; 02:11 +0530'];
    cmp = mount(InboxPane, { target: document.body, props: { emails: mail(headers), initialOpenEmailId: 'm1', onviewheaders: (id: string) => asked.push(id) } });
    expect(document.querySelector('[data-testid="raw-headers"]')).toBeNull();
    const b = [...document.querySelectorAll('button')].find((x) => x.textContent === '[ VIEW HEADERS ]') as HTMLElement;
    b.click();
    flushSync();
    const raw = document.querySelector('[data-testid="raw-headers"]')?.textContent ?? '';
    expect(raw).toContain('X-Desk-Ext: 158');
    expect(raw).toContain('Received: from seat-2 by desk;');
    expect(asked).toEqual(['m1']);
  });
});

describe('archive: night desk paths', () => {
  it('maps the desk page and the fax to the night-desk asset folder', () => {
    expect(fictionToAsset('http://archive.thehum.invalid/night-desk/desk-rota.html')).toBe('/artefacts/night-desk/desk-rota.html');
    expect(isAssetPath('/artefacts/night-desk/fax-f1.png')).toBe(true);
  });
  it('view-source of the desk page keeps the comment with the extension', () => {
    const src = readFileSync('public/artefacts/night-desk/desk-rota.html', 'utf8');
    const comments = highlightHtml(src).filter((s) => s.kind === 'comment');
    expect(comments.map((c) => c.text).join(' ')).toMatch(/\b977\b/);
  });
});

describe('help panel', () => {
  it('defaults to Wakefield words and follows the case', () => {
    cmp = mount(HelpPanel, { target: document.body, props: {} });
    expect(document.body.textContent).toContain('say hi to torch042');
    expect(document.body.textContent).toContain('all three groups');
    unmount(cmp);
    document.body.innerHTML = '';
    cmp = mount(HelpPanel, { target: document.body, props: { caseId: 'night-desk' } });
    expect(document.body.textContent).toContain('say hi to wren19');
    expect(document.body.textContent).toContain('all four groups');
    expect(document.body.textContent).toContain('wren19, tally and lowtide');
    expect(document.body.textContent).toContain('then CLOSE THE DESK, or stay');
    expect(document.body.textContent).not.toMatch(/three groups|torch042|close the case/);
  });
});
