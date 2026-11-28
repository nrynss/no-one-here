import type { Contact, ContactId } from '../core/case/types.js';

// Kokoro voices that ship in the asset bucket (voices/<name>.bin, listed in public/manifest.json).
// All four come from the kokoro-js voice list. Each contact role gets one, so a call is
// recognisable by voice alone:
//   bm_george  ally     british male, calm and warm (grade C)
//   am_onyx    watcher  american male, low and flat (grade D, suits a paranoid reader)
//   af_nova    gone     american female, thin and distant (grade C)
//   af_sky     voice    american female, light and unplaceable (grade C-)
// To add a voice: download voices/<name>.bin, add it to the manifest and to this list.
export const SHIPPED_VOICES = ['bm_george', 'am_onyx', 'af_nova', 'af_sky'] as const;

// Contact id -> Kokoro voice name. Throws when a contact has an unknown voice or two contacts share one.
export function buildVoiceRegistry(contacts: Pick<Contact, 'id' | 'voiceId'>[]): Map<ContactId, string> {
  const registry = new Map<ContactId, string>();
  const owner = new Map<string, ContactId>();
  for (const c of contacts) {
    if (!(SHIPPED_VOICES as readonly string[]).includes(c.voiceId)) {
      throw new Error(`contact ${c.id} has voice ${c.voiceId}, which is not a shipped Kokoro voice`);
    }
    const other = owner.get(c.voiceId);
    if (other !== undefined) throw new Error(`contacts ${other} and ${c.id} share voice ${c.voiceId}`);
    owner.set(c.voiceId, c.id);
    registry.set(c.id, c.voiceId);
  }
  return registry;
}

// Relay code rule: the contact-string filter rewrites any run of 7 or more digits (spaces and dashes
// included) to a 555-01XX number, so a contact must never speak all three groups of the relay code.
// Contacts only ever say one three-digit group at a time, a group that fragments already show.
// Kokoro would read "971" as a number ("nine hundred seventy one"), so a three-digit group is spoken digit by digit.
export function speakable(text: string): string {
  return text.replace(/(?<!\d)(\d)(\d)(\d)(?!\d)/g, '$1, $2, $3,');
}
