// The authored emails (public/artefacts/<case>/emails/*.txt): "From:" and "Subject:" headers, optional further header lines
// (Date:, To:, Received:, X-Desk-Ext:), a blank line, the body.
// One same-origin GET each. A missing or malformed file yields null and the game plays on without the mail.
import type { EmailItem } from '../panels/inbox/types.js';
import { EMAIL_COLD_OPEN, EMAIL_COLD_OPEN_ND, EMAIL_DESK_PAGE_ND, EMAIL_SHIFT_SWAP_ND, EMAIL_SITE_POINTER, isAssetPath, isNightDesk, WAKEFIELD_SEED } from './artefacts.js';

/** A mail that also carries its raw header lines (the Night Desk's VIEW HEADERS). W3b adds `headers` to EmailItem itself. */
export type HeaderedMail = EmailItem & { headers?: string[] };

/** From, Subject, then any number of `Name: value` lines, a blank line, the body. Extra lines are kept in `headers`. */
export function parseMail(text: string, id: string, date: string): HeaderedMail | null {
  const m = /^From: (.+)\nSubject: (.+)\n((?:[A-Za-z][A-Za-z-]*: .*\n)*)\n([\s\S]+)$/.exec(text.replace(/\r\n/g, '\n').trim());
  if (!m) return null;
  const extra = m[3]!.split('\n').filter(Boolean);
  const mail: HeaderedMail = { id, from: m[1]!.trim(), date, subject: m[2]!.trim(), body: m[4]!.trim(), unread: true };
  if (extra.length) mail.headers = [`From: ${mail.from}`, `Subject: ${mail.subject}`, ...extra];
  return mail;
}

export async function loadMail(path: string, id: string, date: string, fetchFn: typeof fetch = fetch): Promise<HeaderedMail | null> {
  if (!isAssetPath(path)) return null;
  try {
    const res = await fetchFn(path, { credentials: 'omit', redirect: 'error' });
    return res.ok ? parseMail(await res.text(), id, date) : null;
  } catch {
    return null;
  }
}

/** The ally greets you when the first live call opens (Beat 1). `caseId` 'night-desk' loads wren19's mail. */
export const coldOpenMail = (seed: number, fetchFn?: typeof fetch, caseId?: string): Promise<EmailItem | null> =>
  isNightDesk(caseId)
    ? loadMail(EMAIL_COLD_OPEN_ND, 'wren19-cold-open', '11:58 PM', fetchFn)
    : seed === WAKEFIELD_SEED
      ? loadMail(EMAIL_COLD_OPEN, 'torch042-cold-open', '11:59 PM', fetchFn)
      : Promise.resolve(null);

/** The ally points at the site once the fax (F1) is in hand (the Night Desk: the rota page). */
export const sitePointerMail = (seed: number, fetchFn?: typeof fetch, caseId?: string): Promise<EmailItem | null> =>
  isNightDesk(caseId)
    ? loadMail(EMAIL_DESK_PAGE_ND, 'wren19-desk-page', '12:20 AM', fetchFn)
    : seed === WAKEFIELD_SEED
      ? loadMail(EMAIL_SITE_POINTER, 'torch042-site-pointer', '12:20 AM', fetchFn)
      : Promise.resolve(null);

/**
 * The Night Desk's F4 mail (id `frag-F4`, the id the strip cue opens). `hop` is the live last header line
 * (signals.ts headerHop): it is appended to the static headers, so VIEW HEADERS ends on the player's own clock.
 */
export async function seat2Mail(hop?: string, fetchFn?: typeof fetch): Promise<HeaderedMail | null> {
  const m = await loadMail(EMAIL_SHIFT_SWAP_ND, 'frag-F4', '1:19 AM', fetchFn);
  if (m && hop) m.headers = [...(m.headers ?? []), hop];
  return m;
}
