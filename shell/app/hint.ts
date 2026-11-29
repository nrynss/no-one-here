// The "what now" strip: one line of plain client text, chosen from the screen's state. No contact speaks here.
// It is static (it changes in one frame, never animates) and it adds no pressure: it only says what is possible.
import type { MicState } from '../panels/comms/types.js';

export interface HintState {
  /** The comms box is on screen (installer and reading background are over). */
  ready: boolean;
  /** Beat 1 (the first exchange) is over. */
  beat1Done: boolean;
  /** A contact is typing or speaking. */
  locked: boolean;
  /** Who is talking while locked. */
  speaker: string;
  /** The contact who opens the game. */
  opener: string;
  mic: MicState;
  mailWaiting: boolean;
  faxWaiting: boolean;
  groupsFilled: number;
  /** The player has been quiet for the idle time with the box open. */
  yourTurn: boolean;
}

/** How long a quiet box waits before the strip says "your turn". */
export const YOUR_TURN_MS = 20_000;

const micOn = (m: MicState): boolean => m === 'idle' || m === 'listening' || m === 'paused';

export function hintFor(s: HintState): string {
  if (!s.ready) return '';
  if (s.locked) return `${s.speaker || s.opener} is talking. wait.`;
  if (s.groupsFilled >= 3) return 'all digits in. press DIAL.';
  if (s.mailWaiting) return 'new mail — open INBOX';
  if (s.faxWaiting) return 'new fax — open the FAX tab';
  if (!s.beat1Done && s.mic === 'denied') return `reply to ${s.opener}: type your name`;
  if (!s.beat1Done && s.mic === 'starting') return `reply to ${s.opener}: type your name. mic is loading.`;
  if (!s.beat1Done) return micOn(s.mic) ? `reply to ${s.opener}: type your name, or speak` : `reply to ${s.opener}: type your name, or press [ MIC ]`;
  if (s.yourTurn) return micOn(s.mic) ? 'your turn. type, or speak.' : 'your turn. type.';
  if (s.groupsFilled > 0) return `dialer: ${s.groupsFilled} of 3 groups. keep asking.`;
  if (s.mic === 'denied') return 'mic blocked. type instead.';
  return '';
}
