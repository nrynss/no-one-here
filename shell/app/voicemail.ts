// Fragment F2, the "second group" voicemail (bible Part 5, fragment table). The mp3 is already the
// telephone-filtered recording (task 14.6), so it plays straight to the shared audio context, the same
// context the modem and the contact voices use. One same-origin GET, no cookies, nothing else leaves the tab.
import type { Fragment } from '../../core/case/types.js';
import { isAssetPath, isNightDesk, VOICEMAIL_F2, VOICEMAIL_F2_ND, WAKEFIELD_SEED } from './artefacts.js';
import type { EmailItem } from '../panels/inbox/types.js';

/** The recording's words, as the transcript every voice line must have (shell-ux, captions). Digits are spelled out. */
export const VOICEMAIL_TRANSCRIPT = "nine... seven... one... she's still on the line.";

/** Who must hear it: the player says what the voicemail gives, to the contact. Digit-free. */
export const VOICEMAIL_WHO = 'torch042 cannot hear this one. tell torch042 what she says.';

export const VOICEMAIL_EMAIL: EmailItem = {
  id: 'frag-F2-voicemail',
  from: 'unknown caller',
  date: '2:14 AM',
  subject: 'Voicemail (1 new message)',
  body: '[voicemail, one new message. the transcript is above.]',
  transcript: VOICEMAIL_TRANSCRIPT,
  unread: true,
};

/** The Night Desk's message (public/artefacts/night-desk/emails/desk-machine-transcript.txt). Digits are spelled out; the nine seconds are marked. */
export const VOICEMAIL_TRANSCRIPT_ND = "desk... desk? ... it's me again. six... one... no. six... two... zero. ... is somebody in seat two?\n\n[nine seconds of open line]";
export const VOICEMAIL_WHO_ND = 'wren19 cannot hear this one. tell wren19 what she says.';

export const VOICEMAIL_EMAIL_ND: EmailItem = {
  id: 'frag-F2-voicemail',
  from: 'answering-machine@thehum.invalid',
  date: '12:07 AM',
  subject: 'Voicemail (1 new message), 00:07',
  body: '[voicemail, one new message. the transcript is above.]',
  transcript: VOICEMAIL_TRANSCRIPT_ND,
  unread: true,
};

/** The line under the transcript: who to tell. Authored per case, no digit but the handle's own. */
export const voicemailWhoFor = (caseId?: string): string => (isNightDesk(caseId) ? VOICEMAIL_WHO_ND : VOICEMAIL_WHO);

/** The inbox row of the voicemail for a case. */
export const voicemailEmailFor = (caseId?: string): EmailItem => (isNightDesk(caseId) ? VOICEMAIL_EMAIL_ND : VOICEMAIL_EMAIL);

/** The recording to play when this fragment unlocks, or null. WAKEFIELD's F2 and the Night Desk's F2 have one. */
export function voicemailFor(seed: number, f: Fragment, caseId?: string): string | null {
  if (f.id !== 'F2') return null;
  if (isNightDesk(caseId)) return VOICEMAIL_F2_ND;
  return seed === WAKEFIELD_SEED ? VOICEMAIL_F2 : null;
}

export interface VoicemailDeps {
  fetchFn?: typeof fetch;
  /** The shared AudioContext (unlockAudio()); undefined when audio is not available. */
  ctx: Pick<AudioContext, 'decodeAudioData' | 'createBufferSource' | 'destination' | 'resume' | 'state'> | undefined;
  /** Called when the recording has played to its end (the turn lock's hold ends here). Not called when playback never starts. */
  onEnd?: () => void;
}

/** Plays the recording. Never throws: the transcript in the inbox and the chat line carry the clue without sound. */
export async function playVoicemail(path: string, { fetchFn = fetch, ctx, onEnd }: VoicemailDeps): Promise<boolean> {
  if (!ctx || !isAssetPath(path)) return false;
  try {
    const res = await fetchFn(path, { credentials: 'omit', redirect: 'error' });
    if (!res.ok) return false;
    const buf = await ctx.decodeAudioData(await res.arrayBuffer());
    if (ctx.state === 'suspended') await ctx.resume();
    const src = ctx.createBufferSource();
    src.buffer = buf;
    src.connect(ctx.destination);
    if (onEnd) src.onended = onEnd;
    src.start();
    return true;
  } catch {
    return false;
  }
}
