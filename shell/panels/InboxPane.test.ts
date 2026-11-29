import { flushSync, mount, unmount } from 'svelte';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import InboxPane from './InboxPane.svelte';
import type { EmailItem, FaxItem } from './inbox/types';

const emails: EmailItem[] = [
  { id: 'e1', from: 'g0stSignal@thehum.invalid', date: '9:17 PM', subject: 're: exchange logs', body: 'look at the ledger', unread: true,
    attachments: [{ name: 'exchange-07.html', url: 'http://archive.thehum.invalid/logs/exchange-07.html' }] },
  { id: 'e2', from: 'pr@electronicfarts.com', date: '2002-03-14', subject: 'Studio Closure Notice', body: 'We regret' },
];
const faxes: FaxItem[] = [
  { id: 'f1', title: 'Ledger page', sender: 'unknown', date: '2002-01-02', imageSrc: '/artefacts/fax/f1.png', unread: true },
  { id: 'f2', title: 'Bad', sender: 'x', date: '2002-01-03', imageSrc: 'https://evil.test/p.png' },
];

let cmp: ReturnType<typeof mount> | undefined;
afterEach(() => {
  if (cmp) unmount(cmp);
  cmp = undefined;
  document.body.innerHTML = '';
});
const render = (props: Record<string, unknown>) => {
  cmp = mount(InboxPane, { target: document.body, props });
};
const click = (el: Element | null | undefined) => {
  (el as HTMLElement).click();
  flushSync();
};
const q = (sel: string) => document.body.querySelector(sel);
const tab = (name: string) => [...document.body.querySelectorAll('[role=tab]')].find((t) => t.textContent?.includes(name));

describe('InboxPane', () => {
  it('lists emails with From, Date, Subject, unread dot and attachment indicator', () => {
    render({ emails, faxes });
    const rows = document.body.querySelectorAll('.row');
    expect(rows).toHaveLength(2);
    expect(rows[0].textContent).toContain('g0stSignal@thehum.invalid');
    expect(rows[0].textContent).toContain('9:17 PM');
    expect(rows[0].textContent).toContain('re: exchange logs');
    expect(rows[0].textContent).toContain('●');
    expect(rows[0].textContent).toContain('[ATT]');
    expect(rows[1].textContent).not.toContain('●');
    expect(tab('INBOX')?.textContent).toContain('[1]');
    expect(tab('FAX')?.textContent).toContain('[1]');
  });

  it('opens a message with period headers, clears unread and reports it', () => {
    const onread = vi.fn();
    render({ emails, faxes, onread });
    click(document.body.querySelectorAll('.row')[0]);
    const body = q('[data-testid=email-body]')!.textContent!;
    expect(body).toContain('FROM:    g0stSignal@thehum.invalid');
    expect(body).toContain('TO:      you');
    expect(body).toContain('SUBJECT: re: exchange logs');
    expect(body).toContain('look at the ledger');
    expect(onread).toHaveBeenCalledWith('email', 'e1');
    expect(tab('INBOX')?.textContent).not.toContain('[');
  });

  it('renders message text as text, not HTML', () => {
    render({ emails: [{ ...emails[1], body: '<img src=x onerror=alert(1)>' }] });
    click(q('.row'));
    expect(q('[data-testid=email-body] img')).toBeNull();
  });

  it('[VIEW] hands the in-fiction URL to the parent', () => {
    const onviewattachment = vi.fn();
    render({ emails, onviewattachment });
    click(q('.row'));
    click(q('.view'));
    expect(onviewattachment).toHaveBeenCalledWith('http://archive.thehum.invalid/logs/exchange-07.html');
  });

  it('pre-opens a message', () => {
    render({ emails, initialOpenEmailId: 'e2' });
    expect(q('[data-testid=email-body]')!.textContent).toContain('We regret');
  });

  it('tells the parent about an unread message that starts open, once', () => {
    const onread = vi.fn();
    render({ emails, initialOpenEmailId: 'e1', onread });
    flushSync();
    expect(onread).toHaveBeenCalledTimes(1);
    expect(onread).toHaveBeenCalledWith('email', 'e1');
    click(q('.row'));
    expect(onread).toHaveBeenCalledTimes(1);
  });

  it('tabs use roving tabindex, arrow keys and a linked tabpanel', () => {
    render({ emails, faxes });
    const inbox = tab('INBOX') as HTMLElement;
    const fax = tab('FAX') as HTMLElement;
    expect([inbox.tabIndex, fax.tabIndex]).toEqual([0, -1]);
    const panel = q('[role=tabpanel]')!;
    expect(inbox.getAttribute('aria-controls')).toBe(panel.id);
    expect(panel.getAttribute('aria-labelledby')).toBe(inbox.id);
    inbox.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
    flushSync();
    expect(fax.getAttribute('aria-selected')).toBe('true');
    expect([inbox.tabIndex, fax.tabIndex]).toEqual([-1, 0]);
    expect(panel.getAttribute('aria-labelledby')).toBe(fax.id);
    fax.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true }));
    flushSync();
    expect(inbox.getAttribute('aria-selected')).toBe('true');
  });

  it('shows a fax with the scan-line overlay, and refuses images outside the asset base', () => {
    render({ emails, faxes });
    click(tab('FAX'));
    const rows = document.body.querySelectorAll('.row');
    click(rows[0]);
    expect(q('.fax img')?.getAttribute('src')).toBe('/artefacts/fax/f1.png');
    expect(q('.fax .scan')).not.toBeNull();
    click(rows[1]);
    expect(q('.fax img')).toBeNull();
    expect(q('[data-testid=fax-viewer]')!.textContent).toContain('NO IMAGE');
  });
});

describe('InboxPane onseen (ends the NEW MAIL line)', () => {
  it('fires on a player click on a row or a tab, never on an arrival', () => {
    const onseen = vi.fn();
    render({ emails, faxes, onseen, openRequest: { n: 1, id: 'e1' } });
    flushSync();
    expect(q('[data-testid=email-body]')!.textContent).toContain('look at the ledger'); // the arrival opened it
    expect(onseen).not.toHaveBeenCalled();
    click(document.body.querySelectorAll('.row')[1]);
    expect(onseen).toHaveBeenCalledTimes(1);
    click(tab('FAX'));
    expect(onseen).toHaveBeenCalledTimes(2);
    click(document.body.querySelector('.row'));
    expect(onseen).toHaveBeenCalledTimes(3);
  });
});

describe('InboxPane layout', () => {
  it('rows hold from, date and the full subject as a title (two-line row)', () => {
    render({ emails, faxes });
    const row = q('.row')!;
    expect([...row.children].map((c) => c.classList[0])).toEqual(['dot', 'from', 'date', 'subject']);
    expect(row.querySelector('.subject')!.getAttribute('title')).toBe('re: exchange logs');
  });

  it('the fax tab gets the faxtab class so the scan fills the body, and the img is contained', () => {
    render({ emails, faxes });
    expect(q('[role=tabpanel]')!.classList.contains('faxtab')).toBe(false);
    click(tab('FAX'));
    expect(q('[role=tabpanel]')!.classList.contains('faxtab')).toBe(true);
    click(document.body.querySelectorAll('.row')[0]);
    expect(q('[data-testid=fax-viewer] .fax img')).not.toBeNull();
    const src = readFileSync(join(__dirname, 'InboxPane.svelte'), 'utf8');
    expect(src).toMatch(/object-fit:\s*contain/);
    expect(src).not.toMatch(/image-rendering:\s*pixelated/);
    expect(src).toMatch(/\.viewer\s*\{[^}]*min-height:\s*40%/);
  });
});
