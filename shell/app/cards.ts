// Character cards. One folder per case: core/case/seeds/<case>/cards/<handle>.md (see seeds/wakefield/cards.ts).
// Bundled at build time, so no fetch. Handles are not unique across cases ('the-voice' is in both), so each case has its own bundle.
import type { Contact } from '../../core/case/types.js';
import { CARDS_DIR, resolveCard } from '../../core/case/seeds/wakefield/cards.js';

const byHandle = (files: Record<string, string>): Record<string, string> =>
  Object.fromEntries(Object.entries(files).map(([path, text]) => [path.slice(path.lastIndexOf('/') + 1).replace(/\.md$/, ''), text]));

/** handle -> card text for Wakefield (and the random seeds, which borrow its role cards). */
export const CARDS: Record<string, string> = byHandle(import.meta.glob('/core/case/seeds/wakefield/cards/*.md', { query: '?raw', import: 'default', eager: true }) as Record<string, string>);
/** handle -> card text for the Night Desk. */
export const NIGHT_DESK_CARDS: Record<string, string> = byHandle(import.meta.glob('/core/case/seeds/night-desk/cards/*.md', { query: '?raw', import: 'default', eager: true }) as Record<string, string>);

/** The card bundle of a case (`graph.caseId`); no caseId means Wakefield. */
export const cardBundle = (caseId?: string): Record<string, string> => (caseId === 'night-desk' ? NIGHT_DESK_CARDS : CARDS);

export { CARDS_DIR };

export function cardFor(contact: Pick<Contact, 'id' | 'handle'>, bundle: Record<string, string> = CARDS): string {
  // shortcut: a contact with no card (no role match) gets a one-line card that keeps the register
  return resolveCard(contact, bundle) ?? `You are ${contact.handle}, a real person in a chat room. Lowercase, terse, typos allowed.`;
}
