import type { ChatAction } from '../../app/guided-types';

export type Contact = {
  handle: string;
  online: boolean;
  /** Display text for the last-seen time, e.g. "9:41 PM" or "2002-03-14 21:02". */
  lastSeen?: string;
};

export type Message = {
  handle: string;
  /** Display time, e.g. "9:14 PM". */
  time: string;
  text: string;
  fromPlayer: boolean;
  /** A button under the line (authored data from the shell, never model text). */
  action?: ChatAction;
};

export type MicState = 'off' | 'starting' | 'idle' | 'listening' | 'paused' | 'denied' | 'error';

/** The plain text beside the mic dot. System voice, never a contact's. */
export const MIC_LABEL: Record<MicState, string> = {
  off: 'mic off',
  starting: 'mic: connecting… voice files loading',
  idle: 'mic on',
  listening: 'mic on — listening',
  paused: 'mic paused — they are talking',
  denied: 'mic blocked — type instead',
  error: 'mic did not start — press [ MIC ] to try again',
};

export const MIC_BLOCKED_TEXT = 'mic blocked — allow it in the browser address bar, or type';
export const MIC_FAILED_TEXT = 'mic could not start — type instead, or press [ MIC ] to try again';
export const TALKING_NOTICE = '(they are still talking. wait.)';

/** The mic button can start the mic from these states only. */
export const canStartMic = (m: MicState): boolean => m === 'off' || m === 'error';

export function presenceLabel(c: Contact): string {
  return c.online ? c.handle : c.lastSeen ? `${c.handle} — last seen ${c.lastSeen}` : c.handle;
}

export function presenceTooltip(c: Contact): string | undefined {
  return c.online ? undefined : `last active: ${c.lastSeen ?? 'unknown'}`;
}

/** The desk status line (episode 2). The count lands once, late. */
export const DESK_STATUS = 'DESK';
export const DESK_ON_SHIFT = 'DESK: 1 ON SHIFT';
