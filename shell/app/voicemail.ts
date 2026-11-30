// Fragment F2, the "second group" voicemail (bible Part 5, fragment table). The mp3 is already the
// telephone-filtered recording (task 14.6), so it plays straight to the shared audio context, the same
// context the modem and the contact voices use. One same-origin GET, no cookies, nothing else leaves the tab.
import type { Fragment } from '../../core/case/types.js';
import { isAssetPath, VOICEMAIL_F2, WAKEFIELD_SEED } from './artefacts.js';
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
  body: `[voicemail, transcript]\n\n${VOICEMAIL_TRANSCRIPT}\n\n${VOICEMAIL_WHO}`,
  unread: true,
};

/** The recording to play when this fragment unlocks, or null. Only WAKEFIELD's F2 has one. */
export function voicemailFor(seed: number, f: Fragment): string | null {
  return seed === WAKEFIELD_SEED && f.id === 'F2' ? VOICEMAIL_F2 : null;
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
