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
};

export type MicState = 'off' | 'idle' | 'listening';

export function presenceLabel(c: Contact): string {
  return c.online ? c.handle : c.lastSeen ? `${c.handle} — last seen ${c.lastSeen}` : c.handle;
}

export function presenceTooltip(c: Contact): string | undefined {
  return c.online ? undefined : `last active: ${c.lastSeen ?? 'unknown'}`;
}
