import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import {
  filterToken, replaceDenylist, replaceHandles, rewriteEmails, rewritePhones, rewriteUrls,
} from './index';

const deny = ['Jane Doe', 'Acme Corp'];

describe('rule 1: phones', () => {
  it('rewrites to 555 format', () => {
    expect(rewritePhones('call 212-867-5309 now')).toMatch(/^call 555-01\d\d now$/);
    expect(rewritePhones('(415) 555 2671')).toMatch(/^555-01\d\d$/);
  });
  it('keeps short numbers', () => expect(rewritePhones('in 2001, 314')).toBe('in 2001, 314'));
  it('is stable on its own output', () => {
    const o = rewritePhones('2128675309');
    expect(rewritePhones(o)).toBe(o);
  });
});

describe('rule 2: emails', () => {
  it('moves the domain to .invalid', () => {
    expect(rewriteEmails('mail bob@gmail.com ok')).toBe('mail bob@thehum.invalid ok');
  });
});

describe('rule 3: urls', () => {
  it('replaces the domain and keeps the path', () => {
    expect(rewriteUrls('see https://example.com/a/b?x=1.')).toBe('see http://archive.thehum.invalid/a/b?x=1.');
    expect(rewriteUrls('www.foo.org')).toBe('http://archive.thehum.invalid');
  });
});

describe('rule 4: handles', () => {
  it('replaces with an in-fiction handle', () => {
    expect(replaceHandles('hi @realuser')).toMatch(/^hi @(torch042|spectre|m0xie)$/);
  });
  it('leaves email local parts alone', () => expect(replaceHandles('a@thehum.invalid')).toBe('a@thehum.invalid'));
  it('ignores short @', () => expect(replaceHandles('@ab')).toBe('@ab'));
});

describe('rule 5: denylist', () => {
  it('redacts case-insensitively', () => {
    expect(replaceDenylist('ask JANE  doe about acme corp.', deny)).toBe('ask [REDACTED] about [REDACTED].');
  });
  it('does not redact inside other words', () => expect(replaceDenylist('Acme Corporation', deny)).toBe('Acme Corporation'));
});

describe('filterToken', () => {
  it('applies all rules', () => {
    const out = filterToken('Jane Doe: 212-867-5309 jd@x.com http://x.com @jd_real', deny);
    expect(out).toMatch(/^\[REDACTED\]: 555-01\d\d jd@thehum\.invalid http:\/\/archive\.thehum\.invalid @(torch042|spectre|m0xie)$/);
  });
  it('passes plain text', () => expect(filterToken('hello there', deny)).toBe('hello there'));
});

// Task 4.5: 500 mock token streams; nothing real survives.
describe('property: filtered streams are clean', () => {
  const phone = fc.tuple(fc.integer({ min: 200, max: 999 }), fc.integer({ min: 200, max: 999 }), fc.integer({ min: 1000, max: 9999 }))
    .map(([a, b, c]) => `${a}-${b}-${c}`);
  const email = fc.tuple(fc.stringMatching(/^[a-z]{3,8}$/), fc.constantFrom('gmail.com', 'yahoo.co.uk', 'corp.net'))
    .map(([u, d]) => `${u}@${d}`);
  const url = fc.tuple(fc.constantFrom('http://', 'https://', 'www.'), fc.stringMatching(/^[a-z]{3,8}$/), fc.constantFrom('.com', '.org', '.io'), fc.constantFrom('', '/x', '/a/b'))
    .map(([p, h, t, path]) => `${p}${h}${t}${path}`);
  const handle = fc.stringMatching(/^[a-z0-9_]{3,10}$/).map((s) => `@${s}`);
  const name = fc.constantFrom('Jane Doe', 'jane doe', 'ACME CORP');
  const word = fc.constantFrom('hey', 'u there', 'lol', 'ok', '...', ' ', 'back', 'to', 'front');
  const token = fc.oneof(word, phone, email, url, handle, name);

  it('500 sequences', () => {
    fc.assert(
      fc.property(fc.array(token, { minLength: 1, maxLength: 40 }), (tokens) => {
        const out = tokens.map((t) => filterToken(t, deny)).join(' | ');
        for (const m of out.match(/\d[\d\s\-().]{5,}\d/g) ?? []) {
          expect(m.replace(/\D/g, '').length < 7 || /^555-01\d\d$/.test(m)).toBe(true);
        }
        for (const m of out.match(/[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g) ?? []) expect(m).toMatch(/\.invalid$/);
        for (const m of out.match(/(?:https?:\/\/|www\.)[^\s/]+/gi) ?? []) expect(m).toMatch(/\.invalid$/);
        expect(out).not.toMatch(/jane\s+doe|acme\s+corp/i);
        for (const m of out.match(/(?<![\w.])@\w+/g) ?? []) expect(['@torch042', '@spectre', '@m0xie']).toContain(m);
      }),
      { numRuns: 500 },
    );
  });
});
