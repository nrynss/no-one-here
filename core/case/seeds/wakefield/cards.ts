// The one source of character cards: core/case/seeds/wakefield/cards/<handle>.md. The game bundles them
// (shell/app/cards.ts) and the eval gate reads the same files (scripts/eval-gate.ts), so what is
// evaluated is what ships. This module is pure: callers supply the handle -> text map.
import voices from './voices.json' with { type: 'json' };

export const CARDS_DIR = 'core/case/seeds/wakefield/cards';
export const cardPathFor = (handle: string): string => `${CARDS_DIR}/${handle}.md`;

type Entry = { role: string; voiceId: string };
export const WAKEFIELD_VOICES = voices as Record<string, Entry>;

const handleOfRole = (role: string): string | undefined => Object.keys(WAKEFIELD_VOICES).find((h) => WAKEFIELD_VOICES[h]!.role === role);
/** voiceId of the WAKEFIELD contact in a role (ally, watcher, gone, voice). */
export const voiceForRole = (role: string): string => WAKEFIELD_VOICES[handleOfRole(role) ?? '']?.voiceId ?? '';

/**
 * The card for a contact. A WAKEFIELD handle gets its own card. A random seed's contact (other handle,
 * same role) gets the role's WAKEFIELD card with the handle swapped in. Undefined when there is none.
 */
export function resolveCard(contact: { id: string; handle: string }, byHandle: Record<string, string>): string | undefined {
  const own = byHandle[contact.handle];
  if (own !== undefined) return own.trim();
  const seedHandle = handleOfRole(contact.id);
  const base = seedHandle === undefined ? undefined : byHandle[seedHandle];
  return base?.trim().split(seedHandle!).join(contact.handle);
}
