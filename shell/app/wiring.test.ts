// W14: the authored WAKEFIELD content is what the game requests, shows and plays.
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { generate } from '../../core/case/generator.js';
import { buildSrcdoc } from '../panels/archive/sanitize.js';
import { fictionToAsset } from '../panels/archive/urls.js';
import { FORUM_HTML, fetchDossierPage, FORUM_URL } from '../reading/dossier.js';
import { ARCHIVE_F3_URL, FAX_F1, isAssetPath, REQUESTED_ASSETS, REVEAL_THREAD_URL, revealThreadFor, VOICEMAIL_F2, WAKEFIELD_BASE } from './artefacts.js';
import { loadMail, parseMail, coldOpenMail } from './artefact-mail.js';
import { ESCAPE, LONG_NIGHT, escapeParts } from './endings.js';
import { archiveUrlFor, confirmLineOf, faxFor } from './script.js';
import { playVoicemail, VOICEMAIL_EMAIL, VOICEMAIL_TRANSCRIPT, voicemailFor } from './voicemail.js';

const g0 = generate(0);
const F = (id: string) => g0.fragments.find((f) => f.id === id)!;
const onDisk = (assetPath: string) => existsSync(join('public', assetPath));
const text = (h: string) => new DOMParser().parseFromString(h, 'text/html').body.textContent!.replace(/\s+/g, ' ').trim();

describe('artefact paths come from one place and exist', () => {
  it('every requested asset is a real file under public/ and passes isAssetPath', () => {
    expect(REQUESTED_ASSETS.length).toBeGreaterThanOrEqual(6);
    for (const p of REQUESTED_ASSETS) {
      expect(isAssetPath(p), p).toBe(true);
      expect(p.startsWith(WAKEFIELD_BASE), p).toBe(true);
      expect(onDisk(p), p).toBe(true);
    }
  });
  it('the fax and the archive page the game opens are the authored files', () => {
    expect(faxFor(F('F1'), 0).imageSrc).toBe(FAX_F1);
    expect(FAX_F1).toBe('/artefacts/wakefield/fax-f1.png');
    expect(archiveUrlFor(F('F3'), 0)).toBe(ARCHIVE_F3_URL);
    expect(fictionToAsset(ARCHIVE_F3_URL)).toBe('/artefacts/wakefield/case-files-f3.html');
    expect(fictionToAsset(REVEAL_THREAD_URL)).toBe('/artefacts/wakefield/reveal-thread.html');
  });
  it('the old guessed paths are gone and no source hardcodes /artefacts/', () => {
    expect(faxFor(F('F1'), 0).imageSrc).not.toContain('/artefacts/fax/');
    expect(archiveUrlFor(F('F3'), 0)).not.toContain('/case-files/');
    const skip = /(\.test\.ts|urls\.ts|artefacts\.ts|inbox\/types\.ts)$/;
    const walk = (d: string): string[] => readdirSync(d).flatMap((n) => (statSync(join(d, n)).isDirectory() ? walk(join(d, n)) : [join(d, n)]));
    for (const f of walk('shell').filter((x) => /\.(ts|svelte)$/.test(x) && !skip.test(x)))
      expect(readFileSync(f, 'utf8'), f).not.toMatch(/['"`]\/artefacts\//);
  });
  it('another seed gets no authored image or page, so it never shows WAKEFIELD\'s', () => {
    const g = generate(5);
    const f = g.fragments[0]!;
    expect(faxFor(f, 5).imageSrc).not.toBe(FAX_F1);
    expect(archiveUrlFor(F('F3'), 5)).not.toBe(ARCHIVE_F3_URL);
    expect(onDisk(faxFor(f, 5).imageSrc)).toBe(false);
  });
  it('the archive page and the reveal thread load in the sandboxed frame with no network', () => {
    for (const [url, mark] of [[ARCHIVE_F3_URL, 'WAKEFIELD'], [REVEAL_THREAD_URL, 'learning from us']] as const) {
      const raw = readFileSync(join('public', fictionToAsset(url)!), 'utf8');
      const doc = buildSrcdoc(raw, { pageUrl: url });
      expect(doc).toContain("default-src 'none'");
      expect(doc).toContain(mark);
      expect(doc).not.toMatch(/<script|onerror=|onclick=/i);
    }
  });
  it('the F3 group is in the page source comment, as the view-source clue needs', () => {
    expect(readFileSync(join('public', fictionToAsset(ARCHIVE_F3_URL)!), 'utf8')).toMatch(/<!--[^>]*086/);
  });
});

describe('reveal thread is gated on the WAKEFIELD seed', () => {
  it('opens for seed 0 only', () => {
    expect(revealThreadFor(0)).toBe(REVEAL_THREAD_URL);
    for (const s of [1, 5, 99]) expect(revealThreadFor(s)).toBeNull();
  });
  it('App.svelte uses the gate, not the raw URL', () => {
    const src = readFileSync('shell/App.svelte', 'utf8');
    expect(src).toContain('revealThreadFor(graph.seed)');
    expect(src).not.toContain('REVEAL_THREAD_URL');
  });
});

describe('dossier: inline text agrees with the artefact files', () => {
  it('the forum thread is served at the artefact path and says what the file says', async () => {
    expect(await fetchDossierPage(fictionToAsset(FORUM_URL)!)).toBe(FORUM_HTML);
    expect(onDisk(fictionToAsset(FORUM_URL)!)).toBe(true);
    const file = text(readFileSync(join('public', fictionToAsset(FORUM_URL)!), 'utf8').replace(/<style>[\s\S]*?<\/style>/, ''));
    const inline = text(FORUM_HTML.replace(/<style>[\s\S]*?<\/style>/, ''));
    expect(inline).toBe(file);
  });
});

describe('voicemail F2', () => {
  it('only WAKEFIELD\'s F2 has a recording, and it is the shipped mp3', () => {
    expect(voicemailFor(0, F('F2'))).toBe(VOICEMAIL_F2);
    expect(voicemailFor(0, F('F1'))).toBeNull();
    expect(voicemailFor(0, F('F3'))).toBeNull();
    expect(voicemailFor(5, generate(5).fragments[1]!)).toBeNull();
    expect(onDisk(VOICEMAIL_F2)).toBe(true);
  });
  it('transcript has no digits and the inbox carries it', () => {
    expect(VOICEMAIL_TRANSCRIPT).not.toMatch(/\d/);
    expect(VOICEMAIL_EMAIL.transcript).toBe(VOICEMAIL_TRANSCRIPT);
  });
  const ctx = () => {
    const src = { buffer: null as unknown, connect: vi.fn(), start: vi.fn() };
    return { src, ctx: { decodeAudioData: vi.fn(async () => ({ duration: 9 })), createBufferSource: vi.fn(() => src), destination: {}, resume: vi.fn(async () => {}), state: 'running' } as never };
  };
  it('fetches only the same-origin path, without cookies, and plays it', async () => {
    const { src, ctx: c } = ctx();
    const fetchFn = vi.fn(async () => new Response(new Uint8Array([1, 2, 3]))) as unknown as typeof fetch;
    expect(await playVoicemail(VOICEMAIL_F2, { fetchFn, ctx: c })).toBe(true);
    expect(fetchFn).toHaveBeenCalledTimes(1);
    expect(vi.mocked(fetchFn).mock.calls[0]).toEqual([VOICEMAIL_F2, { credentials: 'omit', redirect: 'error' }]);
    expect(src.start).toHaveBeenCalled();
  });
  it('refuses any path that is not an asset, and never throws on failure', async () => {
    const { ctx: c } = ctx();
    const fetchFn = vi.fn(async () => new Response('x')) as unknown as typeof fetch;
    for (const bad of ['https://evil.test/a.mp3', '/other/a.mp3', '/artefacts/../x.mp3']) expect(await playVoicemail(bad, { fetchFn, ctx: c })).toBe(false);
    expect(fetchFn).not.toHaveBeenCalled();
    expect(await playVoicemail(VOICEMAIL_F2, { fetchFn: (async () => new Response('', { status: 404 })) as typeof fetch, ctx: c })).toBe(false);
    expect(await playVoicemail(VOICEMAIL_F2, { fetchFn: (async () => { throw new Error('offline'); }) as typeof fetch, ctx: c })).toBe(false);
    expect(await playVoicemail(VOICEMAIL_F2, { fetchFn, ctx: undefined })).toBe(false);
  });
});

describe('authored emails', () => {
  it('parse the shipped files', () => {
    const t = readFileSync('public/artefacts/wakefield/emails/torch042-cold-open.txt', 'utf8');
    const m = parseMail(t, 'x', '1:00 AM')!;
    expect(m.from).toBe('torch042@thehum.invalid');
    expect(m.subject).toBe('oh thank god');
    expect(m.body).toContain('someone finally logged in');
    expect(parseMail('no headers', 'x', 'd')).toBeNull();
  });
  it('are requested at the real path, WAKEFIELD only, and carry no relay digits', async () => {
    const fetchFn = vi.fn(async (p: string) => new Response(readFileSync(join('public', p), 'utf8'))) as unknown as typeof fetch;
    const m = await coldOpenMail(0, fetchFn);
    expect(m?.subject).toBe('oh thank god');
    expect(vi.mocked(fetchFn).mock.calls[0]![0]).toBe('/artefacts/wakefield/emails/torch042-cold-open.txt');
    expect(await coldOpenMail(5, fetchFn)).toBeNull();
    expect(await loadMail('https://evil.test/x.txt', 'x', 'd', fetchFn)).toBeNull();
    for (const f of ['torch042-cold-open', 'torch042-site-pointer']) expect(readFileSync(`public/artefacts/wakefield/emails/${f}.txt`, 'utf8')).not.toMatch(/086|971|314/);
  });
});

describe('endings text is the authored text', () => {
  const dir = 'core/case/seeds/wakefield/endings';
  it('Escape: the held line is the last line of escape.txt, the rest is the body', () => {
    const lines = readFileSync(join(dir, 'escape.txt'), 'utf8').trim().split('\n');
    expect(ESCAPE.held).toBe(lines[lines.length - 1]);
    expect(ESCAPE.body).toBe(lines.slice(0, -1).join('\n').trim());
    expect(ESCAPE.body).toContain('you got out. it let you.');
    expect(escapeParts('a\n\nb')).toEqual({ body: 'a', held: 'b' });
  });
  it('Long Night is long-night.txt on one line', () => {
    expect(LONG_NIGHT).toBe(readFileSync(join(dir, 'long-night.txt'), 'utf8').trim().replace(/\s*\n+\s*/g, ' '));
    expect(LONG_NIGHT).toContain('same night');
  });
});

describe('confirmLineOf names the evidence, never a digit', () => {
  it('says fax, voicemail and archive for the Wakefield case', () => {
    const g = generate(0);
    const line = (id: string) => confirmLineOf(g, g.fragments.find((f) => f.id === id)!);
    expect(line('F1')).toBe('Fax group confirmed');
    expect(line('F2')).toBe('Voicemail group confirmed');
    expect(line('F3')).toBe('Archive group confirmed');
    expect([line('F1'), line('F2'), line('F3')].join(' ')).not.toMatch(/\d/);
  });
});
