import type { CaseGraph, Contact, FactKey, Fragment, SaveState } from '../case/types.js';
import { extractFacts, extractFactsSoft, type Contract, type D1Classifier } from '../parser/index.js';
import { filterToken } from '../filter/index.js';
import { wakefieldEcho } from '../case/seeds/wakefield/echo-rules.js';

/** The ally leaves mid-sentence: who, and how many characters of the message the player gets to see. */
export interface Disappearance {
  contact: Contact;
  truncateAt: number;
  at: string; // ISO time of the cut-off, shown as the last-seen time
}

export const ECHO_ID = 'ECHO';
// Beat flags live in shownFacts (like the bluffs), so a saved game does not repeat a beat.
const ECHO_DONE = 'beat:echo';
const GONE_DONE = 'beat:disappearance';

export type Permission = 'location' | 'microphone' | 'camera';

export interface SubmitResult {
  facts: FactKey[]; // facts read from this input (plus any derived)
  unlockedFragment: Fragment | null; // set when a gate just unlocked
  /** Set when the line matched no contract and the next gate is still shut: the ladder rung just reached (1 or 2). */
  nudge?: { gate: string; rung: number };
}

/** The nudge ladder (horror-tone rule 8): the third unanswered turn at a gate hands over the real fragment. */
export const NUDGE_FRAGMENT_AT = 3;

/** A contact scheduled to speak, with the fragment it may now say (if any). */
export type ScheduledContact = Contact & { authorisedFragment?: Fragment };

// R6.2: pure fiction, identical whether or not the read worked.
const BLUFFS: Record<Permission, string> = {
  location: "you think you're smart. but i already know where you live.",
  microphone: 'i can hear you breathing. you do not need to speak.',
  camera: 'i can see you. you look tired.',
};

// shortcut: default contracts cover only the facts the generator's gates ask for
// (greeting, site-pointer). Upgrade when graphs carry their own contracts.
const DEFAULT_CONTRACTS: Contract[] = [
  { factKey: 'greeting', keywords: ['hi', 'hello', 'hey', 'here'], phrases: [], phoneticCodes: [] },
  { factKey: 'site-pointer', keywords: ['site', 'website'], phrases: [], phoneticCodes: [] },
];

// A fact the player can only produce once a fragment is held (mirrors the solver's
// FRAGMENT_FACTS): the ally points at the site only after F1.
const NEEDS_FRAGMENT: Record<FactKey, string> = { 'site-pointer': 'F1' };

/** Deterministic game core. Synchronous. Never calls the cast engine. */
export class GameCore {
  readonly state: SaveState;
  private readonly queue: Fragment[] = [];
  // What the player typed this session. Memory only: never saved, never sent (R5.6, R13.3).
  private readonly inputs: string[] = [];
  // Unanswered turns per gate. Memory only: a reload starts the ladder again, which only makes it slower.
  private readonly misses = new Map<string, number>();

  constructor(
    private readonly graph: CaseGraph,
    state: SaveState,
    private readonly contracts: Contract[] = DEFAULT_CONTRACTS,
    private readonly denylist: string[] = [],
    private readonly d1?: D1Classifier, // optional soft-parser rung; used only by submitAsync
  ) {
    this.state = structuredClone(state);
  }

  /** Reads facts from PLAYER input and unlocks at most one gate. */
  submit(input: string): SubmitResult {
    this.record(input);
    return this.apply(extractFacts(input, this.contracts), input);
  }

  /**
   * Same as submit, plus the d1 soft rung when a classifier was given and the base layer found
   * nothing. d1 can only name a fact of a contract it was asked about; the fragment rule below
   * and the gate rules apply to its facts exactly as to base-layer facts. Without a classifier
   * this is submit().
   */
  async submitAsync(input: string): Promise<SubmitResult> {
    if (!this.d1) return this.submit(input);
    this.record(input);
    let facts: FactKey[];
    try {
      facts = await extractFactsSoft(input, this.contracts, this.d1);
    } catch {
      facts = extractFacts(input, this.contracts); // d1 failed to load or run: play on without it
    }
    return this.apply(facts, input);
  }

  private record(input: string): void {
    const t = input.trim();
    if (t) this.inputs.push(t.slice(0, 200));
    if (this.inputs.length > 20) this.inputs.shift();
  }

  /** Moves the story forward to beat n. Never backwards. */
  enterBeat(n: number): void {
    if (this.state.currentBeat < n) this.state.currentBeat = n;
  }

  setEnding(e: SaveState['endingReached']): void {
    this.state.endingReached = e;
  }

  /**
   * Echo beat (R5.6, R9.8). Once the player has shown two real facts, queues one authorised
   * line: something they typed, with one word swapped for a word of the same class (wakefieldEcho).
   * Written here, not by the model. Returns true when it queued the line. Fires once per save.
   *
   * Null handling (bible beat 5): when no typed line has a word that can be swapped safely, there
   * is no echo and the beat is NOT marked done, so it is tried again after the player's next line.
   * A player who never types an echoable line simply never gets the echo; nothing else waits on it.
   * Lines holding digits are never considered: an echo is model-facing text and a typed relay
   * group must not reach the model through it.
   */
  scheduleEcho(): boolean {
    const st = this.state;
    if (st.shownFacts.includes(ECHO_DONE)) return false;
    if (st.shownFacts.filter((k) => !k.includes(':')).length < 2) return false;
    const echo = wakefieldEcho(this.inputs.filter((l) => !/\d/.test(l)), this.graph.seed);
    if (!echo) return false;
    st.shownFacts.push(ECHO_DONE);
    this.authorise({ id: ECHO_ID, medium: 'chat', value: echo.text, verified: false });
    return true;
  }

  /**
   * Disappearance beat (R9.7). Once two fragments are out, the ally's next turn is cut off.
   * Marks the ally offline in the state. Fires once per save.
   */
  scheduleDisappearance(now: Date = new Date()): Disappearance | null {
    const st = this.state;
    const ally = this.graph.contacts[0];
    if (!ally || st.shownFacts.includes(GONE_DONE) || st.contactStates[ally.id]?.disappeared) return null;
    if (st.unlockedFragments.length < 2) return null;
    const at = now.toISOString();
    st.shownFacts.push(GONE_DONE);
    st.contactStates[ally.id] = { online: false, lastSeen: at, disappeared: true };
    return { contact: ally, truncateAt: 18 + (Math.abs(this.graph.seed) * 7 + 3) % 20, at };
  }

  /** The contact who speaks next: the first one that has not disappeared. */
  activeContact(): Contact | null {
    return this.graph.contacts.find((c) => !this.state.contactStates[c.id]?.disappeared) ?? null;
  }

  private apply(read: FactKey[], input: string): SubmitResult {
    const st = this.state;
    const facts = read.filter((k) => {
      const need = NEEDS_FRAGMENT[k];
      return need === undefined || st.unlockedFragments.includes(need);
    });
    // The first line after the handle is the greeting, whatever it says: removes the dead end at the first gate.
    if (facts.length === 0 && st.unlockedFragments.length === 0 && !st.shownFacts.includes('greeting') && /[\p{L}\p{N}]/u.test(input)) {
      facts.push('greeting');
    }
    const have = new Set<FactKey>(st.shownFacts);
    if (st.unlockedFragments.length > 0) have.add('has-fragment');
    for (const f of facts) have.add(f);

    const gate = this.graph.gates.find(
      (g) =>
        !st.unlockedFragments.includes(g.unlocksFragment) &&
        g.requiredFacts.length > 0 &&
        g.requiredFacts.every((k) => have.has(k)),
    );
    const fresh = facts.filter((f) => !st.shownFacts.includes(f)); // before they are recorded below
    for (const f of fresh) st.shownFacts.push(f);
    if (!gate) {
      const pending = this.graph.gates.find((g) => !st.unlockedFragments.includes(g.unlocksFragment));
      // A line that only repeats facts already shown ("hello, anyone here?" again) is a miss too, or rule 8 breaks.
      if (!pending || fresh.length > 0) return { facts, unlockedFragment: null };
      const n = (this.misses.get(pending.id) ?? 0) + 1;
      this.misses.set(pending.id, n);
      if (n < NUDGE_FRAGMENT_AT) return { facts, unlockedFragment: null, nudge: { gate: pending.id, rung: n } };
      return { facts, unlockedFragment: this.unlock(pending.unlocksFragment) };
    }
    return { facts, unlockedFragment: this.unlock(gate.unlocksFragment) };
  }

  private unlock(id: string): Fragment | null {
    const fragment = this.graph.fragments.find((f) => f.id === id) ?? null;
    if (!fragment) return null;
    this.state.unlockedFragments.push(fragment.id);
    this.state.currentBeat += 1;
    return fragment;
  }

  /** Queues a fragment the cast may say on the next scheduled contact. */
  authorise(fragment: Fragment): void {
    if (!this.queue.some((f) => f.id === fragment.id)) this.queue.push(fragment);
  }

  /** Next contact to speak, carrying one queued fragment. Null when nothing is queued. */
  scheduleContact(): ScheduledContact | null {
    const fragment = this.queue.shift();
    if (!fragment) return null;
    const contact = this.activeContact();
    if (!contact) return null;
    return { ...contact, authorisedFragment: fragment };
  }

  /** A permission was denied. Returns its bluff line the first time, then null. Changes no gate. */
  denyPermission(permission: Permission): string | null {
    const key = `bluff:${permission}`;
    if (this.state.shownFacts.includes(key)) return null;
    this.state.shownFacts.push(key);
    return filterToken(BLUFFS[permission], this.denylist);
  }
}
