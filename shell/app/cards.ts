// Character cards (Group 13 writes them to cast/cards/<role>.md). Bundled at build time, so no fetch.
import type { Contact } from '../../core/case/types.js';

const cards = import.meta.glob('/cast/cards/*.md', { query: '?raw', import: 'default', eager: true }) as Record<string, string>;

export function cardFor(contact: Pick<Contact, 'handle' | 'cardPath'>, bundle: Record<string, string> = cards): string {
  const hit = bundle['/' + contact.cardPath];
  // shortcut: until Group 13 ships the cards, a one-line card keeps the register
  return hit ?? `You are ${contact.handle}, a 2001 chat user. Lowercase, terse, typos allowed. Never act like an assistant.`;
}
