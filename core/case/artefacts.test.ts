// Task 14.4-14.8: the WAKEFIELD artefacts exist, load in the archive iframe, and hold the right fragments.
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { generate } from './generator';
import { filterToken } from '../filter';
import { sanitizeHtml } from '../../shell/panels/archive/sanitize';
import { fictionToAsset, isAssetPath, normaliseFictionUrl } from '../../shell/panels/archive/urls';
import { DOSSIER_LOGS } from '../../shell/reading/dossier';

const DIR = 'public/artefacts/wakefield';
const files = (d = DIR): string[] => readdirSync(d).flatMap((n) => (statSync(join(d, n)).isDirectory() ? files(join(d, n)) : [join(d, n)]));
const read = (name: string): string => readFileSync(join(DIR, name), 'utf8');
const html = files().filter((f) => f.endsWith('.html'));
const text = (h: string): string => new DOMParser().parseFromString(h, 'text/html').body.textContent ?? '';
const graph = generate(0);
const group = (id: string): string => /\b(\d{3})\b/.exec(graph.fragments.find((f) => f.id === id)!.value)![1]!;

describe('wakefield artefacts', () => {
  it('lists the expected files', () => {
    const names = files().map((f) => f.slice(DIR.length + 1)).sort();
    for (const n of ['case-files-f3.html', 'fax-f1.png', 'voicemail-f2.mp3', 'reveal-thread.html', 'forum-thread-0417.html', 'press-clipping.html', 'shutdown-notice.html', 'emails/torch042-cold-open.txt', 'emails/torch042-site-pointer.txt', 'chat-torch042.html', 'chat-spectre.html', 'chat-m0xie.html', 'chat-lobby.html']) {
      expect(names).toContain(n);
    }
  });

  it('every path passes isAssetPath, and no file is SVG', () => {
    for (const f of files()) {
      expect(isAssetPath('/' + f.replace(/^public\//, ''))).toBe(true);
      expect(f).not.toMatch(/\.svg$/);
    }
  });

  it('every page: no script, no external URL, links stay in the fiction', () => {
    for (const f of html) {
      const raw = readFileSync(f, 'utf8');
      expect(raw).not.toMatch(/<(script|iframe|object|embed|svg|img|link|form)\b/i);
      expect(raw).not.toMatch(/\bon\w+\s*=/i);
      for (const [, u] of raw.matchAll(/\b(?:href|src)="([^"]*)"/g)) {
        const url = normaliseFictionUrl(u!);
        expect(url, `${f}: ${u}`).not.toBeNull();
        expect(isAssetPath(fictionToAsset(url!)!)).toBe(true);
      }
      for (const [, u] of raw.matchAll(/https?:\/\/([^/\s"'<>]+)/g)) expect(u!.endsWith('.invalid'), `${f}: ${u}`).toBe(true);
      const clean = sanitizeHtml(raw, { pageUrl: 'http://archive.thehum.invalid/wakefield/x.html' });
      expect(clean).toContain('<style>');
      expect(text(clean).length).toBeGreaterThan(40);
    }
  });

  it('F1 fax: a PNG, and the generator script carries group, list and note from the F1 fragment', () => {
    const png = readFileSync(join(DIR, 'fax-f1.png'));
    expect([...png.subarray(0, 4)]).toEqual([0x89, 0x50, 0x4e, 0x47]);
    const py = readFileSync('scripts/gen-fax.py', 'utf8');
    expect(py).toContain(group('F1'));
    for (const w of ['1.  FAX', '2.  LINE', '3.  SITE', 'read them back to front']) expect(py).toContain(w);
    expect(graph.fragments[0]!.value).toContain('1. FAX / 2. LINE / 3. SITE');
  });

  it('F3 archive page: group is in an HTML comment (view-source only), not in the rendered page', () => {
    const raw = read('case-files-f3.html');
    expect(raw).toMatch(new RegExp(`<!--[^>]*group ${group('F3')}[^>]*-->`));
    const clean = sanitizeHtml(raw, { pageUrl: 'http://archive.thehum.invalid/wakefield/case-files-f3.html' });
    expect(clean).not.toContain(group('F3'));
  });

  it('F2 voicemail: script reads the group digits, mp3 is at most 20 s', () => {
    const src = readFileSync('scripts/gen-voicemail.ts', 'utf8');
    expect(group('F2')).toBe('971');
    expect(src).toContain("'nine... seven... one... she is still on the line.'");
    const mp3 = statSync(join(DIR, 'voicemail-f2.mp3')).size;
    expect((mp3 * 8) / 48000).toBeLessThanOrEqual(20); // encoded at 48 kbit/s
  });

  it('no fragment digits, ordered code or ledger hint leaks outside its own artefact', () => {
    for (const f of files().filter((x) => /\.(html|txt)$/.test(x))) {
      const t = readFileSync(f, 'utf8');
      expect(t).not.toContain(graph.relayCode);
      expect(t).not.toMatch(/back to front/i);
      for (const id of ['F1', 'F2']) expect(t, `${f} leaks ${id}`).not.toContain(group(id));
      if (!f.endsWith('case-files-f3.html')) expect(t, `${f} leaks F3`).not.toContain(group('F3'));
    }
  });

  it('chat logs stop mid-sentence, and match the shell dossier text', () => {
    for (const [handle, msgs] of Object.entries(DOSSIER_LOGS)) {
      const raw = read(`chat-${handle}.html`);
      for (const m of msgs) expect(raw).toContain(m.text);
      expect(msgs[msgs.length - 1]!.text).not.toMatch(/[.!?"]$/);
    }
    const lobby = text(read('chat-lobby.html')).trim().split('\n').filter((l) => l.startsWith('['));
    expect(lobby[lobby.length - 1]).not.toMatch(/[.!?"]$/);
  });

  it('reveal thread: posts end mid-sentence and say the engine was learning', () => {
    const raw = read('reveal-thread.html');
    const posts = [...raw.matchAll(/<td class="what">([\s\S]*?)<\/td>/g)].map((m) => text(m[1]!).trim());
    expect(posts.length).toBeGreaterThanOrEqual(3);
    for (const p of posts.slice(0, 3)) expect(p).not.toMatch(/[.!?"]$/);
    expect(raw).toMatch(/learning from us/);
  });

  it('emails: the cold open greets, the site pointer sends the player to the page source', () => {
    expect(read('emails/torch042-cold-open.txt')).toContain('someone finally logged in');
    expect(read('emails/torch042-site-pointer.txt')).toMatch(/the site went up/);
    expect(read('emails/torch042-site-pointer.txt')).toMatch(/made of/);
  });

  it('is untouched by the contact-string filter', () => {
    for (const f of files().filter((x) => /\.(html|txt)$/.test(x))) {
      const t = f.endsWith('.html') ? text(readFileSync(f, 'utf8').replace(/<style>[\s\S]*?<\/style>/, '')) : readFileSync(f, 'utf8');
      expect(filterToken(t, []), f).toBe(t);
    }
  });
});
