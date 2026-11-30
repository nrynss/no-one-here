import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import {
  createStreamFilter, filterToken, hasForeignGroup, replaceDenylist, replaceHandles, rewriteEmails, rewritePhones, rewriteUrls,
} from './index';

const deny = ['Jane Doe', 'Acme Corp', 'Zoë Müller'];

describe('rule 1: phones', () => {
  it('rewrites to 555 format', () => {
    expect(rewritePhones('call 212-867-5309 now')).toMatch(/^call 555-01\d\d now$/);
    expect(rewritePhones('(415) 555 2671')).toMatch(/^555-01\d\d$/);
  });
  it('allows / separators', () => expect(rewritePhones('212/867/5309')).toMatch(/^555-01\d\d$/));
  it('rewrites digits glued to letters', () => {
    expect(rewritePhones('x2128675309')).toMatch(/^x555-01\d\d$/);
    expect(rewritePhones('2128675309x')).toMatch(/^555-01\d\dx$/);
    expect(rewritePhones('ext2128675309')).toMatch(/^ext555-01\d\d$/);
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
  it('covers bare domains with a listed TLD', () => {
    expect(rewriteUrls('github.com/user')).toBe('http://archive.thehum.invalid/user');
    expect(rewriteUrls('go to t.me/x now')).toBe('go to http://archive.thehum.invalid/x now');
    expect(rewriteUrls('discord.gg/abc')).toBe('http://archive.thehum.invalid/abc');
    expect(rewriteUrls('example.com.')).toBe('http://archive.thehum.invalid.');
  });
  it('covers any scheme and leading //', () => {
    expect(rewriteUrls('ftp://x.com')).toBe('http://archive.thehum.invalid');
    expect(rewriteUrls('hxxp://evil.com/p')).toBe('http://archive.thehum.invalid/p');
    expect(rewriteUrls('see //evil.com/p')).toBe('see http://archive.thehum.invalid/p');
  });
  it('passes archive.thehum.invalid through', () => {
    expect(rewriteUrls('http://archive.thehum.invalid/a')).toBe('http://archive.thehum.invalid/a');
  });
  it('leaves non-URLs alone', () => {
    expect(rewriteUrls('e.g. file.txt, ok. 3.14')).toBe('e.g. file.txt, ok. 3.14');
    expect(rewriteUrls('bob@thehum.invalid')).toBe('bob@thehum.invalid');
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
  it('sees through zero-width characters', () => {
    expect(replaceDenylist('Jane\u200BDoe', deny)).toBe('[REDACTED]');
    expect(replaceDenylist('J\u200Bane Doe', deny)).toBe('[REDACTED]');
  });
  it('matches NFD and NFC forms both ways', () => {
    expect(replaceDenylist('Zoe\u0308 Mu\u0308ller', deny)).toBe('[REDACTED]');
    expect(replaceDenylist('Zoë Müller', ['Zoe\u0308 Mu\u0308ller'])).toBe('[REDACTED]');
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

describe('createStreamFilter', () => {
  const run = (pieces: string[]): string => {
    const f = createStreamFilter(deny);
    return pieces.map((p) => f.push(p)).join('') + f.flush();
  };
  it('catches entities split across tokens', () => {
    expect(run(['call ', '212-', '867-', '5309', ' ok'])).toMatch(/^call 555-01\d\d ok$/);
    expect(run(['bob@', 'gmail.com'])).toBe('bob@thehum.invalid');
    expect(run(['@bo', 'b_real'])).toMatch(/^@(torch042|spectre|m0xie)$/);
    expect(run(['Jane', ' Doe'])).toBe('[REDACTED]');
    expect(run(['www.', 'evil.com'])).toBe('http://archive.thehum.invalid');
  });
  it('passes plain text through intact', () => {
    expect(run(['u ', 'there', '? ', 'lol ', 'ok ', 'back ', 'to ', 'front ', 'now'])).toBe('u there? lol ok back to front now');
  });
});

// Task 4.5: 500 mock token streams split at random points; nothing real survives.
describe('property: filtered streams are clean', () => {
  const phone = fc.tuple(fc.integer({ min: 200, max: 999 }), fc.integer({ min: 200, max: 999 }), fc.integer({ min: 1000, max: 9999 }), fc.constantFrom('-', ' ', '.', '/', ''))
    .map(([a, b, c, sep]) => `${a}${sep}${b}${sep}${c}`);
  const email = fc.tuple(fc.stringMatching(/^[a-z]{3,8}$/), fc.constantFrom('gmail.com', 'yahoo.co.uk', 'corp.net'))
    .map(([u, d]) => `${u}@${d}`);
  const url = fc.tuple(fc.constantFrom('http://', 'https://', 'ftp://', '//', 'www.', ''), fc.stringMatching(/^[a-z]{3,8}$/), fc.constantFrom('.com', '.org', '.io', '.gg', '.me'), fc.constantFrom('', '/x', '/a/b'))
    .map(([p, h, t, path]) => `${p}${h}${t}${path}`);
  const handle = fc.stringMatching(/^[a-z0-9_]{3,10}$/).map((s) => `@${s}`);
  const name = fc.constantFrom('Jane Doe', 'jane doe', 'ACME CORP', 'Jane\u200BDoe', 'Zoe\u0308 Mu\u0308ller', 'zoë müller');
  const word = fc.constantFrom('hey', 'u there', 'lol', 'ok', '...', 'back', 'to', 'front');
  const wrapped = fc.tuple(fc.constantFrom("'", '*', '`', '"', '{', '~', '$', '+', '=', '!', '-', '('), handle).map(([w, h]) => `${w}${h}`);
  const entity = fc.oneof(word, phone, email, url, handle, wrapped, name);
  const stream = fc.array(entity, { minLength: 1, maxLength: 30 }).map((xs) => xs.join(' '));
  const split = stream.chain((text) =>
    fc.uniqueArray(fc.integer({ min: 1, max: Math.max(1, text.length - 1) }), { maxLength: 20 })
      .map((cuts) => {
        const pts = [0, ...cuts.filter((c) => c < text.length).sort((a, b) => a - b), text.length];
        return pts.slice(1).map((end, i) => text.slice(pts[i], end));
      }),
  );

  it('500 sequences', () => {
    fc.assert(
      fc.property(split, (pieces) => {
        const f = createStreamFilter(deny);
        const out = pieces.map((p) => f.push(p)).join('') + f.flush();
        for (const m of out.replace(/@(?:torch042|spectre|m0xie)/g, '@x').match(/\d[\d\s\-().\/]*\d/g) ?? []) {
          expect(m.replace(/\D/g, '').length < 7 || /^555-01\d\d$/.test(m)).toBe(true);
        }
        for (const m of out.match(/[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g) ?? []) expect(m).toMatch(/\.invalid$/);
        for (const m of out.match(/(?:[a-z]+:\/\/|\/\/|www\.)[^\s/]+|[a-z0-9-]+\.(?:com|org|io|gg|me|net)\b/gi) ?? []) {
          expect(m).toMatch(/\.invalid$|^[a-z0-9.-]+@?$/i);
          expect(m).not.toMatch(/\.(?:com|org|io|gg|me|net)$/i);
        }
        expect(out.normalize('NFKC').replace(/\p{Cf}/gu, '')).not.toMatch(/jane\s*doe|acme\s+corp|zoë\s+müller/iu);
        for (const m of out.match(/(?<![\w.])@\w+/g) ?? []) expect(['@torch042', '@spectre', '@m0xie']).toContain(m);
      }),
      { numRuns: 500 },
    );
  });
});

describe('CodeRabbit follow-ups (PR #4)', () => {
  it('rewrites an email whose local part has !, keeping the local part', () => {
    expect(filterToken('alice!@a.io', [])).toBe('alice!@thehum.invalid');
  });
  it('rewrites a URL whose userinfo looks like our host but whose hostname is external', () => {
    expect(filterToken('http://archive.thehum.invalid:@a.io/', [])).toBe('http://archive.thehum.invalid/');
    expect(filterToken('http://archive.thehum.invalid@a.io/x', [])).not.toContain('a.io');
  });
  it('keeps URLs whose hostname is already ours, and a sentence period after a bare host', () => {
    expect(rewriteUrls('http://archive.thehum.invalid:80/x')).toBe('http://archive.thehum.invalid:80/x');
    expect(rewriteUrls('See www.foo.org.')).toBe('See http://archive.thehum.invalid.');
  });
  it('redacts a denylist entry that contains a symbol separator', () => {
    expect(replaceDenylist('meet A+B today', ['A+B'])).toBe('meet [REDACTED] today');
  });
  it.each(["'@jsmith'", '*@jsmith*', '`@jsmith`', 'hi!@jsmith', 'a=@jsmith', 'x-@jsmith', '{@jsmith}', '~@jsmith', '$@jsmith', '+@jsmith'])(
    'still rewrites the handle in %s',
    (t) => expect(filterToken(t, [])).not.toContain('jsmith'),
  );
  it('keeps the email fix after the handle rule', () => {
    expect(filterToken('alice!@a.io', [])).toBe('alice!@thehum.invalid');
  });
});

describe('hasForeignGroup', () => {
  const groups = ['314', '971', '086'];
  it('rejects a line that holds a 3-digit group the case does not have', () => {
    expect(hasForeignGroup("it's 3 1 9", groups)).toBe(true);
    expect(hasForeignGroup('try three one nine', groups)).toBe(true);
    expect(hasForeignGroup('319', groups)).toBe(true);
  });
  it('passes a line with no group, or with one of the case groups', () => {
    expect(hasForeignGroup('have a look at the fax. go on.', groups)).toBe(false);
    expect(hasForeignGroup('it says 314', groups)).toBe(false);
    expect(hasForeignGroup('it was 2002', groups)).toBe(false);
  });
});
