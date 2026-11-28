// torch042's two authored emails (public/artefacts/wakefield/emails/*.txt): "From:" and "Subject:" headers, a blank line, the body.
// One same-origin GET each. A missing or malformed file yields null and the game plays on without the mail.
import type { EmailItem } from '../panels/inbox/types.js';
import { EMAIL_COLD_OPEN, EMAIL_SITE_POINTER, isAssetPath, WAKEFIELD_SEED } from './artefacts.js';

export function parseMail(text: string, id: string, date: string): EmailItem | null {
  const m = /^From: (.+)\nSubject: (.+)\n\n([\s\S]+)$/.exec(text.replace(/\r\n/g, '\n').trim());
  return m ? { id, from: m[1]!.trim(), date, subject: m[2]!.trim(), body: m[3]!.trim(), unread: true } : null;
}

export async function loadMail(path: string, id: string, date: string, fetchFn: typeof fetch = fetch): Promise<EmailItem | null> {
  if (!isAssetPath(path)) return null;
  try {
    const res = await fetchFn(path, { credentials: 'omit', redirect: 'error' });
    return res.ok ? parseMail(await res.text(), id, date) : null;
  } catch {
    return null;
  }
}

/** torch042 greets you when the first live call opens (Beat 2). */
export const coldOpenMail = (seed: number, fetchFn?: typeof fetch): Promise<EmailItem | null> =>
  seed === WAKEFIELD_SEED ? loadMail(EMAIL_COLD_OPEN, 'torch042-cold-open', '11:59 PM', fetchFn) : Promise.resolve(null);

/** torch042 points at the site once the fax (F1) is in hand. */
export const sitePointerMail = (seed: number, fetchFn?: typeof fetch): Promise<EmailItem | null> =>
  seed === WAKEFIELD_SEED ? loadMail(EMAIL_SITE_POINTER, 'torch042-site-pointer', '12:20 AM', fetchFn) : Promise.resolve(null);
