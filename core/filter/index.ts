import { normalise } from '../parser/normalise';
import { digitsOf } from '../parser/digits';

const FICTION_HANDLES = ['torch042', 'spectre', 'm0xie'];
const REDACTED = '[REDACTED]';

function hash(s: string): number {
  let h = 0;
  for (const ch of s) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return h;
}

// Rule 1: phone numbers (7+ digits) -> 555-01XX
export function rewritePhones(text: string): string {
  return text.replace(/[+(]?\d[\d\s\-().\/]{5,}\d/g, (m) => {
    const digits = m.replace(/\D/g, '');
    if (digits.length < 7) return m;
    if (/^555-01\d\d$/.test(m)) return m;
    return `555-01${String(hash(digits) % 100).padStart(2, '0')}`;
  });
}

// Rule 2: emails -> same local part at thehum.invalid
export function rewriteEmails(text: string): string {
  return text.replace(/([A-Za-z0-9._%+\-!#$&'*=?^`{|}~]+)@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)+/g, (m, local: string) =>
    m.toLowerCase().endsWith('@thehum.invalid') ? m : `${local}@thehum.invalid`,
  );
}

// Rule 3: URLs -> archive.thehum.invalid, path kept.
// Covers any scheme://, leading //, www., and bare label.tld(/path) for a short TLD list.
const TLDS = 'com|net|org|io|me|gg|ly|co|app|dev|xyz|info|us|uk';
const HOST = String.raw`[^\s/?#,;!)\]"']*[^\s/?#,;!)\]"'.]`;
const URL_RE = new RegExp(
  '(?:' + [
    String.raw`[a-z][a-z0-9+.-]*:\/\/${HOST}`,
    String.raw`(?<![\w:/.])\/\/${HOST}`,
    String.raw`(?<![\w@./-])www\.${HOST}`,
    String.raw`(?<![\w@./-])(?:[a-z0-9-]+\.)+(?:${TLDS})(?![\w-])`,
  ].map((a) => `(?:${a})`).join('|') + String.raw`)([^\s]*)`,
  'gi',
);
// True when the URL's real hostname (after any user:pass@, before any :port) is already ours.
function isArchiveHost(m: string): boolean {
  const authority = m.replace(/^(?:[a-z][a-z0-9+.-]*:)?\/\//i, '').split(/[/?#]/, 1)[0]!;
  const host = authority.slice(authority.lastIndexOf('@') + 1).replace(/:\d*$/, '');
  return host.toLowerCase() === 'archive.thehum.invalid';
}
export function rewriteUrls(text: string): string {
  return text.replace(URL_RE, (m, rest: string) => {
    if (isArchiveHost(m)) return m;
    const tail = rest.replace(/[.,;:!?)\]]+$/, '');
    return `http://archive.thehum.invalid${tail}${rest.slice(tail.length)}`;
  });
}

// Rule 4: @handles -> an in-fiction handle. The lookahead skips the @thehum.invalid that rule 2
// writes after an email local part such as alice!, so only that domain is exempt.
export function replaceHandles(text: string): string {
  return text.replace(/(?<![\w.])@(?!thehum\.invalid)([A-Za-z0-9_]{3,})/g, (m, name: string) =>
    FICTION_HANDLES.includes(name) ? m : `@${FICTION_HANDLES[hash(name) % FICTION_HANDLES.length]}`,
  );
}

// Rule 5: denylisted names -> [REDACTED]. Whole-word, case-insensitive, NFKC, format chars stripped.
const fold = (s: string): string => s.normalize('NFKC').replace(/\p{Cf}/gu, '');
export function replaceDenylist(text: string, denylist: string[]): string {
  let out = fold(text);
  for (const entry of denylist) {
    const n = normalise(fold(entry));
    if (n === '') continue;
    const body = n.split(' ').map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('[\\s\\p{P}\\p{S}]*');
    out = out.replace(new RegExp(`(?<![\\p{L}\\p{N}])${body}(?![\\p{L}\\p{N}])`, 'giu'), REDACTED);
  }
  return out;
}

export function filterToken(token: string, denylist: string[]): string {
  return replaceDenylist(replaceHandles(rewriteUrls(rewriteEmails(rewritePhones(token)))), denylist);
}

// Trailing words held back so an entity still arriving is seen whole.
// Six covers a spaced phone number like "+1 (212) 867 5309".
const HOLD_WORDS = 6;

// Filters a token stream so entities split across tokens are filtered whole.
// Holds back the trailing words, and only releases text up to a cut that no
// entity crosses (filtering both sides apart gives the same text as together).
// Call flush() at end of stream.
export function createStreamFilter(denylist: string[]): { push(chunk: string): string; flush(): string } {
  const hold = Math.max(HOLD_WORDS, ...denylist.map((d) => normalise(d).split(' ').length + 1));
  let pending = '';
  return {
    push(chunk: string): string {
      pending += chunk;
      const starts = [...pending.matchAll(/\S+/g)].map((w) => w.index);
      const whole = filterToken(pending, denylist);
      for (let k = starts.length - hold; k > 0; k--) {
        const ready = filterToken(pending.slice(0, starts[k]), denylist);
        if (ready + filterToken(pending.slice(starts[k]), denylist) === whole) {
          pending = pending.slice(starts[k]);
          return ready;
        }
      }
      return '';
    },
    flush(): string {
      const rest = pending;
      pending = '';
      return filterToken(rest, denylist);
    },
  };
}

/**
 * Post-check for a contact line. True when the line holds a 3-digit group (typed or spoken) that is
 * not one of the case's own groups: the model may invent one ("it's 3 1 9"), and a player who
 * types it would waste turns. A line with a real group passes here; the cue never carries one.
 */
export function hasForeignGroup(text: string, caseGroups: readonly string[]): boolean {
  return digitsOf(text).some((d) => d.length === 3 && !caseGroups.includes(d));
}
