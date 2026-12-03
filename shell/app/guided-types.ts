// Cross-slice types for the guided path. This file is the one place the slices (bridge, comms pane,
// inbox/archive/dialer panes, App) agree on shapes. Every new member of an existing interface is
// OPTIONAL here, so main stays green while each slice lands; the slice that owns the consumer makes it
// required when it is done. Only the S1 slice edits this file.
import type { Fragment } from '../../core/case/types.js';

/** A button under a chat line: opens the item the contact just pointed at. */
export interface ChatAction {
  label: string;
  kind: 'fax' | 'mail' | 'archive';
  id: string;
}

/** Ask the inbox to open an item in one step (fax: switch to the FAX tab and open the row). */
export interface OpenRequest {
  kind: 'mail' | 'fax';
  id: string;
}

/**
 * The strip cue for the open lead. `text` is chat-safe: no digit, no hidden-page text.
 * It clears when the item is opened from anywhere (`onopened`), not only from its chip.
 */
export interface Cue {
  lead: string; // fragment id of the open lead
  kind: 'fax' | 'mail' | 'voicemail' | 'archive';
  itemId: string; // the inbox row id or archive URL to open
  text: string;
}

export interface DeliverOptions {
  cue?: Cue;
}

/**
 * What the guided path adds to Bridge's UiPort (shell/app/bridge.ts). Declared here so S2 (bridge), S3
 * (comms pane) and S5 (App) build against one shape. S2 merges these into UiPort; until then they are optional.
 */
export interface GuidedUiPort {
  /** A fragment was delivered (not found). The cue says what to do with it. */
  deliver?(f: Fragment, opts?: DeliverOptions): void;
  /** Put an "Open ..." chip under the contact's latest line. */
  offerOpen?(handle: string, action: ChatAction): void;
  /** The player reported a lead (or the floor accepted it): fill its group in the dialer. */
  acknowledge?(leadId: string, via: 'report' | 'floor'): void;
  /** All groups are found: the dialer can be dialled. */
  dialReady?(): void;
}

/** Bridge.onPlayerInput gains the recipient the pane shows. */
export type OnPlayerInput = (text: string, to?: string) => Promise<void>;

/** What the shell reads from GameCore (core/contracts/index.ts) to drive the guided path. */
export interface GuidedCore {
  found(id: string): boolean;
  foundIds(): string[];
  currentLead(): Fragment | null;
  dialDigits(): (string | null)[];
  hint(leadId?: string): { lead: string; rung: 1 | 2; text: string } | null;
  hintRung(id: string): 0 | 1 | 2;
  asked(fact: string): boolean;
  floorAck(role: string): string | null;
}

/**
 * Night Desk final-act events (spec sections 6 and 7). Shapes only: W3a emits them, W3b/W4 render them.
 * Presence and silence are protocol events, never model text.
 */
export type DeskEvent =
  | { type: 'presence'; handle: string; online: boolean }
  | { type: 'silence'; ms: number } // case-clock milliseconds, not wall clock
  | { type: 'ring-back'; phase: 'incoming' | 'answered' | 'missed' };

/** What the dialer pane needs for the ring-back: INCOMING text and an [ ANSWER ] button. */
export interface RingBackUi {
  incoming(): void;
  /** The ring ended: answered, or auto-answered after the third ring. */
  stopIncoming(): void;
}
