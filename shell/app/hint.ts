// The "what now" strip: one line of plain client text, chosen from the screen's state. No contact speaks here.
// It is static (it changes in one frame, never animates) and it adds no pressure: it only says what is possible.
import type { MicState } from '../panels/comms/types.js';
import type { Cue } from './guided-types.js';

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
  /** The one open cue ("go and open this"). Empty text means none. It clears when the item is opened from any pane. */
  cue: string;
  /** What the open lead is (delivered, not yet found), or null. Used once its cue is gone. */
  leadKind: Cue['kind'] | null;
  /** The contact the player is writing to. */
  to: string;
  groupsFilled: number;
  /** How many groups the case has (three in Wakefield, four in the Night Desk). The dial hint waits for all of them. */
  groupsTotal: number;
  /** The reveal is over and the close button shows. */
  closeReady: boolean;
  /** The close button's own words for this case (see closeLabel). */
  closeLabel: string;
  /** The player has been quiet for the idle time with the box open. */
  yourTurn: boolean;
}

/** How long a quiet box waits before the strip says "your turn". */
export const YOUR_TURN_MS = 20_000;

const micOn = (m: MicState): boolean => m === 'idle' || m === 'listening' || m === 'paused';

/** After the item is open, the strip says what to do with it. Never a digit, never the answer. */
const LEAD_LINE: Record<Cue['kind'], (to: string) => string> = {
  fax: (to) => `read the fax. tell ${to} the group on it.`,
  voicemail: (to) => `listen, or read the transcript. tell ${to} the group.`,
  mail: (to) => `read the message. tell ${to} the group in it.`,
  archive: (to) => `read the page. tell ${to} the group you find.`,
};

/** What [ NEED A HINT? ] says when no lead is open: nothing is waiting to be found. */
export const NO_LEAD_HINT = 'say hi and ask what happened. they will point you to the next thing.';
export const DIAL_HINT = 'press DIAL, or say dial, call, ring or connect.';
export const CLOSE_HINT = 'close the case, or stay. nothing else is left.';
/** The close button's own words (it shows them in brackets). One place, so the strip and the button agree. */
export const closeLabel = (desk: boolean): string => (desk ? 'CLOSE THE DESK' : 'close the case');
export const closeHint = (label: string): string => `${label}, or stay. nothing else is left.`;
/** A line typed to the voice gets no answer. `null` means the case is already closed: no close prompt. The client says so in plain words; the model never speaks here. */
export const quietLine = (label: string | null): string => (label === null ? 'the line is quiet. the case is closed.' : `the line is quiet. ${label}, or stay.`);

export function hintFor(s: HintState): string {
  if (!s.ready) return '';
  if (s.closeReady) return closeHint(s.closeLabel);
  if (s.locked) return `${s.speaker || s.opener} is talking. wait.`;
  if (s.groupsTotal > 0 && s.groupsFilled >= s.groupsTotal) return DIAL_HINT;
  if (s.cue) return s.cue;
  if (!s.beat1Done && s.mic === 'denied') return `reply to ${s.opener}: say hi, or ask who it is`;
  if (!s.beat1Done && s.mic === 'starting') return `reply to ${s.opener}: say hi, or ask who it is. mic is loading.`;
  if (!s.beat1Done) return micOn(s.mic) ? `reply to ${s.opener}: say hi, or ask who it is. you can speak.` : `reply to ${s.opener}: say hi, or ask who it is. [ MIC ] to speak.`;
  if (s.leadKind) return LEAD_LINE[s.leadKind](s.to);
  if (s.yourTurn) return micOn(s.mic) ? 'your turn. type, or speak.' : 'your turn. type.';
  if (s.mic === 'denied') return 'mic blocked. type instead.';
  return '';
}
