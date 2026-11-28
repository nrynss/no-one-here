// Character cards. The one source is core/case/seeds/wakefield/cards/<handle>.md (see seeds/wakefield/cards.ts).
// Bundled at build time, so no fetch.
import type { Contact } from '../../core/case/types.js';
import { CARDS_DIR, resolveCard } from '../../core/case/seeds/wakefield/cards.js';

const files = import.meta.glob('/core/case/seeds/wakefield/cards/*.md', { query: '?raw', import: 'default', eager: true }) as Record<string, string>;

/** handle -> card text, from the bundled files. */
export const CARDS: Record<string, string> = Object.fromEntries(
  Object.entries(files).map(([path, text]) => [path.slice(path.lastIndexOf('/') + 1).replace(/\.md$/, ''), text]),
);

export { CARDS_DIR };

export function cardFor(contact: Pick<Contact, 'id' | 'handle'>, bundle: Record<string, string> = CARDS): string {
  // shortcut: a contact with no card (no role match) gets a one-line card that keeps the register
  return resolveCard(contact, bundle) ?? `You are ${contact.handle}, a real person in a 2002 chat room. Lowercase, terse, typos allowed.`;
}
