// FragmentId, ContactId, GateId: opaque string aliases
export type FragmentId = string;
export type ContactId = string;
export type GateId = string;

// FactKey: a string identifying a fact the parser can extract
export type FactKey = string;

// Fragment: a clue piece
export interface Fragment {
  id: FragmentId;
  medium: 'chat' | 'email' | 'fax' | 'archive' | 'dialer';
  value: string;        // the actual clue content
  verified: boolean;    // true = carries in-fiction "verified" mark
  /** What a contact may say about this item: chat-safe, no digit, no hidden-page text. The model gets this, never `value`. */
  cue?: string;
}

// Gate: an unlock contract
export interface Gate {
  id: GateId;
  requiredFacts: FactKey[];   // AND: all must be shown
  unlocksFragment: FragmentId;
  hint1: string;        // free hint
  hint2: string;        // costs in-world wait
  solution: string;     // available via explicit "give up"
}

// Contact: a cast member
export interface Contact {
  id: ContactId;
  handle: string;       // e.g. "torch042"
  voiceId: string;      // Kokoro voice ID
  cardPath: string;     // path to character card file
}

// Ending
export interface Ending {
  id: 'escape' | 'long-night' | 'unfinished';
  textPath?: string;    // path to authored text file
}

// CaseGraph: the full case
export interface CaseGraph {
  seed: number;
  /** Absent means Wakefield and the random seeds. Authored cases name themselves ('night-desk'). */
  caseId?: string;
  fragments: Fragment[];
  gates: Gate[];
  contacts: Contact[];
  relayCode: string;    // groups of 3 digits joined by '-', e.g. "086-971-314" (3 groups) or 4 groups for night-desk
  endings: Ending[];
}

// ContactState: per-contact runtime state
export interface ContactState {
  online: boolean;
  lastSeen: string | null;   // ISO timestamp or null
  disappeared: boolean;
}

// SaveState: serialisable game state
export interface SaveState {
  seed: number;
  /** Absent means Wakefield. */
  caseId?: string;
  unlockedFragments: FragmentId[];
  shownFacts: FactKey[];
  contactStates: Record<ContactId, ContactState>;
  currentBeat: number;
  endingReached: 'escape' | 'long-night' | 'unfinished' | null;
  createdAt: string;    // ISO timestamp
  updatedAt: string;    // ISO timestamp
}
