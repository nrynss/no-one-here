import type { CaseGraph, Contact, FactKey, Fragment, SaveState } from '../case/types.js';
import { extractFacts, extractFactsSoft, type Contract, type D1Classifier } from '../parser/index.js';
import { filterToken } from '../filter/index.js';

export type Permission = 'location' | 'microphone' | 'camera';

export interface SubmitResult {
  facts: FactKey[]; // facts read from this input (plus any derived)
  unlockedFragment: Fragment | null; // set when a gate just unlocked
}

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
    return this.apply(extractFacts(input, this.contracts));
  }

  /**
   * Same as submit, plus the d1 soft rung when a classifier was given and the base layer found
   * nothing. d1 can only name a fact of a contract it was asked about; the fragment rule below
   * and the gate rules apply to its facts exactly as to base-layer facts. Without a classifier
   * this is submit().
   */
  async submitAsync(input: string): Promise<SubmitResult> {
    if (!this.d1) return this.submit(input);
    let facts: FactKey[];
    try {
      facts = await extractFactsSoft(input, this.contracts, this.d1);
    } catch {
      facts = extractFacts(input, this.contracts); // d1 failed to load or run: play on without it
    }
    return this.apply(facts);
  }

  private apply(read: FactKey[]): SubmitResult {
    const st = this.state;
    const facts = read.filter((k) => {
      const need = NEEDS_FRAGMENT[k];
      return need === undefined || st.unlockedFragments.includes(need);
    });
    const have = new Set<FactKey>(st.shownFacts);
    if (st.unlockedFragments.length > 0) have.add('has-fragment');
    for (const f of facts) have.add(f);

    const gate = this.graph.gates.find(
      (g) =>
        !st.unlockedFragments.includes(g.unlocksFragment) &&
        g.requiredFacts.length > 0 &&
        g.requiredFacts.every((k) => have.has(k)),
    );
    for (const f of facts) if (!st.shownFacts.includes(f)) st.shownFacts.push(f);
    if (!gate) return { facts, unlockedFragment: null };

    const fragment = this.graph.fragments.find((f) => f.id === gate.unlocksFragment) ?? null;
    if (!fragment) return { facts, unlockedFragment: null };
    st.unlockedFragments.push(fragment.id);
    st.currentBeat += 1;
    return { facts, unlockedFragment: fragment };
  }

  /** Queues a fragment the cast may say on the next scheduled contact. */
  authorise(fragment: Fragment): void {
    if (!this.queue.some((f) => f.id === fragment.id)) this.queue.push(fragment);
  }

  /** Next contact to speak, carrying one queued fragment. Null when nothing is queued. */
  scheduleContact(): ScheduledContact | null {
    const fragment = this.queue.shift();
    if (!fragment) return null;
    const contact = this.graph.contacts.find((c) => {
      const s = this.state.contactStates[c.id];
      return !s?.disappeared;
    });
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
