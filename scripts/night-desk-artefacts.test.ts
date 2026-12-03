// Episode 2 (Night Desk) artefacts: files exist, the page source and mail headers hold the evidence,
// no decoy leaks into the wrong file, no 7+ digit run, and the voicemail transcript matches its script.
// Lives here, not under public/, so it is not copied into dist.
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { filterToken } from '../core/filter';
import { sanitizeHtml } from '../shell/panels/archive/sanitize';
import { fictionToAsset, isAssetPath, normaliseFictionUrl } from '../shell/panels/archive/urls';

const DIR = 'public/artefacts/night-desk';
const files = (d = DIR): string[] => readdirSync(d).flatMap((n) => (statSync(join(d, n)).isDirectory() ? files(join(d, n)) : [join(d, n)]));
const read = (name: string): string => readFileSync(join(DIR, name), 'utf8');
const textOf = (h: string): string => new DOMParser().parseFromString(h, 'text/html').body.textContent ?? '';
const page = 'http://archive.thehum.invalid/night-desk/desk-rota.html';
const words = (s: string): string => s.toLowerCase().replace(/[^a-z' ]+/g, ' ').replace(/\s+/g, ' ').trim();
const textFiles = () => files().filter((f) => /\.(html|txt)$/.test(f));

describe('night-desk artefacts', () => {
  it('lists the expected files, none of them SVG', () => {
    const names = files().map((f) => f.slice(DIR.length + 1));
    for (const n of ['fax-f1.png', 'voicemail-f2.mp3', 'desk-rota.html', 'reveal-thread.html', 'shutdown-notice.html', 'forum-thread-1213.html', 'press-clipping.html', 'emails/wren19-cold-open.txt', 'emails/wren19-desk-page.txt', 'emails/seat2-shift-swap.txt', 'emails/desk-machine-transcript.txt']) {
      expect(names).toContain(n);
    }
    for (const f of files()) {
      expect(isAssetPath('/' + f.replace(/^public\//, ''))).toBe(true);
      expect(f).not.toMatch(/\.svg$/);
    }
  });

  it('every page: no script, no external URL, no animation, links stay in the fiction', () => {
    for (const f of files().filter((x) => x.endsWith('.html'))) {
      const raw = readFileSync(f, 'utf8');
      expect(raw).not.toMatch(/<(script|iframe|object|embed|svg|img|link|form|marquee)\b/i);
      expect(raw).not.toMatch(/\bon\w+\s*=|@keyframes|animation|transition/i);
      for (const [, u] of raw.matchAll(/\b(?:href|src)="([^"]*)"/g)) {
        const url = normaliseFictionUrl(u!);
        expect(url, `${f}: ${u}`).not.toBeNull();
        expect(isAssetPath(fictionToAsset(url!)!)).toBe(true);
      }
      for (const [, u] of raw.matchAll(/https?:\/\/([^/\s"'<>]+)/g)) expect(u!.endsWith('.invalid'), `${f}: ${u}`).toBe(true);
      expect(textOf(sanitizeHtml(raw, { pageUrl: page })).length).toBeGreaterThan(40);
    }
  });

  it('desk page: exactly the two source comments, group only in source, decoy room 311 visible, footer counter', () => {
    const raw = read('desk-rota.html');
    expect([...raw.matchAll(/<!--([\s\S]*?)-->/g)].map((m) => m[1]!.trim())).toEqual([
      'desk rota, extension 977, logged 03:58. leave this comment in.',
      'visitors: 000001. read since 03:58.',
    ]);
    const clean = sanitizeHtml(raw, { pageUrl: page });
    expect(clean).not.toContain('977');
    expect(textOf(clean)).toContain('room 311');
    expect(textOf(clean)).toContain('Visitors: 000001');
    expect(raw).not.toMatch(/seat 2:|viewer/i);
  });

  it('mail headers: static X-Desk-Ext 158 in the header block, decoy 305 only in the body', () => {
    const [head, body] = read('emails/seat2-shift-swap.txt').split('\n\n');
    expect(head).toMatch(/^X-Desk-Ext: 158$/m);
    expect(head).toMatch(/^From: seat2@desk\.thehum\.invalid$/m);
    expect(head).toMatch(/^Date: Thu, 13 Dec 2001 01:19$/m);
    expect(head).not.toContain('305');
    expect(body).toContain('305');
    expect(body).not.toContain('158');
  });

  it('fax: a PNG, and the generator carries the circled group, struck decoy and the order note', () => {
    expect([...readFileSync(join(DIR, 'fax-f1.png')).subarray(0, 4)]).toEqual([0x89, 0x50, 0x4e, 0x47]);
    const py = readFileSync('scripts/gen-fax-night-desk.py', 'utf8');
    for (const w of ['NIGHT DESK - HANDOVER - 12/13 DEC', 'EXT 403', 'EXT 217', '00:07', '01:19', '02:41', '03:58', 'Read the desk back the way it rang.', 'Earliest first. - T.']) expect(py).toContain(w);
    for (const g of ['620', '158', '977']) expect(py).not.toContain(g);
  });

  it('voicemail: transcript has the script words and the open-line marker; 9 s open line; no beep before it', () => {
    const src = readFileSync('scripts/gen-voicemail-night-desk.ts', 'utf8');
    const script = /VOICEMAIL_SCRIPT = "([^"]+)"/.exec(src)![1]!;
    const mail = read('emails/desk-machine-transcript.txt');
    expect(words(mail)).toContain(words(script));
    expect(mail).toContain('[nine seconds of open line]');
    expect(src).toContain('OPEN_LINE_SECONDS = 9');
    const secs = (statSync(join(DIR, 'voicemail-f2.mp3')).size * 8) / 48000; // CBR 48 kbit/s
    expect(secs).toBeGreaterThan(30);
    expect(secs).toBeLessThan(40);
  });

  it('reveal thread: every post stops mid-sentence, and it says the caller was practising', () => {
    const raw = read('reveal-thread.html');
    const posts = [...raw.matchAll(/<td class="what">([\s\S]*?)<\/td>/g)].map((m) => textOf(m[1]!).trim());
    expect(posts).toHaveLength(4);
    for (const p of posts) expect(p).not.toMatch(/[.!?"]$/);
    expect(raw).toMatch(/practising how callers talk/);
    expect(raw).toMatch(/it was warm because<\/td>/); // never completed
  });

  it('no relay code, no 7+ digit run, no group outside its own artefact, no real brand', () => {
    for (const f of textFiles()) {
      const t = readFileSync(f, 'utf8');
      expect(t, f).not.toMatch(/\d{7}/);
      expect(t, f).not.toContain('620-158-403-977');
      expect(t, f).not.toMatch(/\b(620|403)\b/);
      expect(t, f).not.toMatch(/Halo|Freelancer|Microsoft|Sony|Nintendo|Sega/);
      if (!f.endsWith('desk-rota.html')) expect(t, f).not.toContain('977');
      if (!f.endsWith('seat2-shift-swap.txt')) expect(t, f).not.toContain('158');
    }
  });

  it('is untouched by the contact-string filter', () => {
    for (const f of textFiles()) {
      const t = f.endsWith('.html') ? textOf(readFileSync(f, 'utf8').replace(/<style>[\s\S]*?<\/style>/, '')) : readFileSync(f, 'utf8').replace(/^(From|To): .*@desk\.thehum\.invalid.*$/gm, ''); // spec address seat2@desk.thehum.invalid is the one allowed subdomain
      expect(filterToken(t, []), f).toBe(t);
    }
  });
});
