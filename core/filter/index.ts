import { normalise } from '../parser/normalise';

// shortcut: filters one token at a time, so an entity split across tokens is not seen.
// Upgrade: buffer the stream in the harness if the model splits numbers or addresses.

const FICTION_HANDLES = ['torch042', 'spectre', 'm0xie'];
const REDACTED = '[REDACTED]';

function hash(s: string): number {
  let h = 0;
  for (const ch of s) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return h;
}

// Rule 1: phone numbers (7+ digits) -> 555-01XX
export function rewritePhones(text: string): string {
  return text.replace(/(?<![\w])[+(]?\d[\d\s\-().]{5,}\d(?![\w])/g, (m) => {
    const digits = m.replace(/\D/g, '');
    if (digits.length < 7) return m;
    if (/^555-01\d\d$/.test(m)) return m;
    return `555-01${String(hash(digits) % 100).padStart(2, '0')}`;
  });
}

// Rule 2: emails -> same local part at thehum.invalid
export function rewriteEmails(text: string): string {
  return text.replace(/([A-Za-z0-9._%+-]+)@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)+/g, (m, local: string) =>
    m.toLowerCase().endsWith('@thehum.invalid') ? m : `${local}@thehum.invalid`,
  );
}

// Rule 3: URLs -> archive.thehum.invalid, path kept
export function rewriteUrls(text: string): string {
  return text.replace(/\b(?:https?:\/\/|www\.)[^\s/?#]+([^\s]*)/gi, (m, rest: string) => {
    const tail = rest.replace(/[.,;:!?)\]]+$/, '');
    const trailing = rest.slice(tail.length);
    if (/^(?:https?:\/\/)?archive\.thehum\.invalid(?:[/?#:]|$)/i.test(m)) return m;
    return `http://archive.thehum.invalid${tail}${trailing}`;
  });
}

// Rule 4: @handles -> an in-fiction handle
export function replaceHandles(text: string): string {
  return text.replace(/(?<![\w.])@([A-Za-z0-9_]{3,})/g, (m, name: string) =>
    FICTION_HANDLES.includes(name) ? m : `@${FICTION_HANDLES[hash(name) % FICTION_HANDLES.length]}`,
  );
}

// Rule 5: denylisted names -> [REDACTED]. Whole-word, case-insensitive, normalised.
export function replaceDenylist(text: string, denylist: string[]): string {
  let out = text;
  for (const entry of denylist) {
    const n = normalise(entry);
    if (n === '') continue;
    const body = n.split(' ').map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('[\\s\\p{P}]+');
    out = out.replace(new RegExp(`(?<![\\p{L}\\p{N}])${body}(?![\\p{L}\\p{N}])`, 'giu'), REDACTED);
  }
  return out;
}

export function filterToken(token: string, denylist: string[]): string {
  return replaceDenylist(replaceHandles(rewriteUrls(rewriteEmails(rewritePhones(token)))), denylist);
}
