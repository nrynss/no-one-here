import type { CaseGraph, Contact, FactKey, Fragment, SaveState } from '../case/types.js';
import { extractFacts, extractFactsSoft, type Contract, type D1Classifier } from '../parser/index.js';
import { filterToken } from '../filter/index.js';
import { wakefieldEcho } from '../case/seeds/wakefield/echo-rules.js';
import { nightDeskEcho } from '../case/seeds/night-desk/echo-rules.js';
import { NIGHT_DESK, nightDeskAsk, nightDeskHint } from '../case/seeds/night-desk/case.js';
import finalAct from '../case/seeds/night-desk/final-act.json' with { type: 'json' };
import { reportsGroup, digitsOf, stripDigits } from '../parser/digits.js';
import { dialDigits, groupOf } from '../guided/dial.js';
import { hintText, WAKEFIELD_SEED } from '../guided/hints.js';
import { floorLine } from '../guided/lines.js';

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
/** Marks a save written by the guided path. Without it, a save with delivered fragments is old: all delivered count as found. */
export const GUIDED_MARK = 'beat:guided';
export const foundKey = (id: string): string => `found:${id}`;

export const WHERE_KEPT = 'where-kept';

export type Permission = 'location' | 'microphone' | 'camera';

export interface SubmitResult {
  facts: FactKey[]; // facts read from this input (plus any derived)
  unlockedFragment: Fragment | null; // set when a gate just unlocked
  /** Set when the line matched no contract and the next gate is still shut: the ladder rung just reached (1 or 2). */
  nudge?: { gate: string; rung: number };
  /** Set when a finding was accepted this turn: the player reported the lead (or the floor accepted it). */
  found?: Fragment;
  /** True when `found` was accepted by the floor, not by a report. */
  viaFloor?: boolean;
  /** Set when the line was a plausible but incomplete guess at the open lead: the lead's fragment id. */
  partial?: string;
}

/** The nudge ladder (horror-tone rule 8): the third unanswered turn at a gate hands over the real fragment. */
export const NUDGE_FRAGMENT_AT = 3;
/**
 * The acceptance floor (horror-tone rule 8). Once a lead is delivered, its fifth unaccepted turn accepts it.
 * A turn is one submit() that does not accept the lead. A line that only brings a new fact is not a miss
 * (a location ask can be answered once for free); a plausible partial guess is a miss. While a lead is open
 * the delivery ladder is frozen: only this counter runs. Memory only: a reload starts it again.
 */
export const ACCEPT_FLOOR_AT = 5;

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
  // Narrow on purpose: "where is the fax?" must not match. Colon-free, so the echo counts it.
  { factKey: WHERE_KEPT, keywords: ['kept', 'archive', 'site', 'website'], phrases: ['case file', 'case files', 'casefile', 'casefiles'], phoneticCodes: [] },
];

/** Night desk adds one fact: the player asks about the mail. Seven keywords, each tested; the ladder delivers F4 anyway. */
export const MAIL_ASK = 'mail-ask';
const MAIL_CONTRACT: Contract = { factKey: MAIL_ASK, keywords: ['mail', 'email', 'e-mail', 'message', 'inbox', 'header', 'headers'], phrases: [], phoneticCodes: [] };
const NIGHT_DESK_PARTIAL = ['fax', 'extension', 'voicemail', 'machine', 'source', 'comment', 'header', 'headers', 'rota'];
/** The contracts a case listens for. Wakefield and the random seeds keep the default list exactly. */
const DESK_WHERE: Contract = { factKey: WHERE_KEPT, keywords: ['rota', 'rotas', 'roster', 'schedule', 'log', 'logs', 'logbook', 'rosta'], phrases: [], phoneticCodes: [] };
export const contractsFor = (graph: CaseGraph): Contract[] => (graph.caseId === NIGHT_DESK ? [...DEFAULT_CONTRACTS, DESK_WHERE, MAIL_CONTRACT] : DEFAULT_CONTRACTS);

/** Words that make a wrong answer a plausible, incomplete guess at the open lead. */
const PARTIAL_BY_MEDIUM: Record<Fragment['medium'], string[]> = {
  fax: ['fax', 'ledger'],
  email: ['mail', 'email', 'message'],
  chat: ['voicemail', 'voice', 'transcript', 'message'],
  archive: ['archive', 'page', 'source', 'comment', 'hidden', 'site'],
  dialer: ['dialer', 'log'],
};
const WAKEFIELD_PARTIAL = ['ledger', 'fax', 'voicemail', 'source', 'comment', 'hidden'];

/** Deterministic game core. Synchronous. Never calls the cast engine. */
export class GameCore {
  readonly state: SaveState;
  private readonly queue: Fragment[] = [];
  // What the player typed this session. Memory only: never saved, never sent (R5.6, R13.3).
  private readonly inputs: string[] = [];
  // Unanswered turns per gate. Memory only: a reload starts the ladder again, which only makes it slower.
  private readonly misses = new Map<string, number>();
  // Unaccepted turns at the open lead. Memory only.
  private leadMisses = 0;
  // Turn counter, and the turn on which the latest finding was accepted (memory only). The echo and the cut
  // wait for the turn after, so the acknowledgement plays on its own.
  private turn = 0;
  private foundTurn = -1;

  constructor(
    private readonly graph: CaseGraph,
    state: SaveState,
    private readonly contracts: Contract[] = contractsFor(graph),
    private readonly denylist: string[] = [],
    private readonly d1?: D1Classifier, // optional soft-parser rung; used only by submitAsync
  ) {
    this.state = structuredClone(state);
    // An old save has no marker and holds delivered fragments: they were all handed over as found.
    const st = this.state;
    if (!st.shownFacts.includes(GUIDED_MARK) && st.unlockedFragments.length > 0) {
      for (const id of st.unlockedFragments) if (!st.shownFacts.includes(foundKey(id))) st.shownFacts.push(foundKey(id));
      st.shownFacts.push(GUIDED_MARK);
    }
  }

  // --- found vs delivered -------------------------------------------------------------------
  /** True when the player has reported this fragment (or the floor accepted it). Delivered is not found. */
  found(id: string): boolean {
    return this.state.shownFacts.includes(foundKey(id));
  }

  /** Fragment ids the player has found, in case order. */
  foundIds(): string[] {
    return this.graph.fragments.filter((f) => this.found(f.id)).map((f) => f.id);
  }

  /** The lead: the first delivered fragment that is not found yet. Null when nothing is open. */
  currentLead(): Fragment | null {
    return this.graph.fragments.find((f) => this.state.unlockedFragments.includes(f.id) && !this.found(f.id)) ?? null;
  }

  /** The nine dialer slots, filled only for found groups. */
  dialDigits(): (string | null)[] {
    return dialDigits(this.graph, this.foundIds());
  }

  /** True when the player asked this fact (colon-free fact key, for example WHERE_KEPT). */
  asked(fact: string): boolean {
    return this.state.shownFacts.includes(fact);
  }

  /** The hint rung already shown for a fragment: 0, 1 or 2. Rebuilt from shownFacts, so it survives a reload. */
  hintRung(id: string): 0 | 1 | 2 {
    const sf = this.state.shownFacts;
    return sf.includes(`hint:${id}:2`) ? 2 : sf.includes(`hint:${id}:1`) ? 1 : 0;
  }

  /**
   * The next hint for the open lead (rung 1 names the place, rung 2 narrows inside it; a third ask repeats
   * rung 2). Null when no lead is open or `leadId` is not the lead. A hint is not a turn: it counts nowhere.
   */
  hint(leadId?: string): { lead: string; rung: 1 | 2; text: string } | null {
    const lead = this.currentLead();
    if (!lead && leadId === undefined && this.graph.caseId === NIGHT_DESK) return this.askHint();
    if (!lead || (leadId !== undefined && leadId !== lead.id)) return null;
    const rung = Math.min(2, this.hintRung(lead.id) + 1) as 1 | 2;
    const key = `hint:${lead.id}:${rung}`;
    if (!this.state.shownFacts.includes(key)) this.state.shownFacts.push(key);
    return { lead: lead.id, rung, text: this.graph.caseId === NIGHT_DESK ? nightDeskHint(this.graph, lead.id, rung) : hintText(this.graph, lead, rung) };
  }

  /** No lead is open: the pending gate says what to ask for next (Night Desk). A hint is not a turn. */
  private askHint(): { lead: string; rung: 1 | 2; text: string } | null {
    const pending = this.graph.gates.find((g) => !this.state.unlockedFragments.includes(g.unlocksFragment));
    if (!pending) return null;
    const id = pending.unlocksFragment;
    const rung = this.state.shownFacts.includes(`ask:${id}:1`) ? 2 : 1; // its own keys: the lead's own hint ladder starts fresh when it arrives
    const text = nightDeskAsk(this.graph, id, rung);
    if (!text) return null;
    const key = `ask:${id}:${rung}`;
    if (!this.state.shownFacts.includes(key)) this.state.shownFacts.push(key);
    return { lead: id, rung, text };
  }

  /** The flat line for an accepted-by-floor finding, once per role. Null the second time. */
  floorAck(role: string): string | null {
    const key = `beat:floor:${role}`;
    if (this.state.shownFacts.includes(key)) return null;
    this.state.shownFacts.push(key);
    return floorLine(role);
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
   * Digits and number words are stripped from a line first: an echo is model-facing text and a typed
   * relay group must not reach the model through it.
   */
  scheduleEcho(): boolean {
    const echo = this.echoFor();
    if (!echo) return false;
    this.state.shownFacts.push(ECHO_DONE);
    this.authorise({ id: ECHO_ID, medium: 'chat', value: echo.text, verified: false });
    return true;
  }

  /** The echo that scheduleEcho would queue now, or null. Changes nothing. */
  private echoFor(): ReturnType<typeof wakefieldEcho> {
    const echo = this.graph.caseId === NIGHT_DESK ? nightDeskEcho : wakefieldEcho;
    const st = this.state;
    if (st.shownFacts.includes(ECHO_DONE)) return null;
    if (this.foundTurn === this.turn) return null; // the acknowledgement plays alone
    if (st.shownFacts.filter((k) => !k.includes(':')).length < 2 && this.foundIds().length < 2) return null;
    // Digits (and number words) are cut out of a line, the line is not dropped: the new play asks the player to type them.
    return echo(this.inputs.map(stripDigits).filter(Boolean), this.graph.seed);
  }

  /**
   * Disappearance beat (R9.7). The turn after the player's second finding (F2's acknowledgement has
   * played), the ally's next turn is cut off. The echo goes first: when it can fire, it takes this turn (this returns null, scheduleEcho() queues it), and the cut comes on the next one. Marks the ally offline. Fires once per save.
   */
  scheduleDisappearance(now: Date = new Date()): Disappearance | null {
    const st = this.state;
    const ally = this.graph.contacts[0];
    if (!ally || st.shownFacts.includes(GONE_DONE) || st.contactStates[ally.id]?.disappeared) return null;
    if (this.foundIds().length < 2 || this.foundTurn === this.turn) return null;
    if (this.echoFor()) return null; // the echo goes first: the caller schedules it, the cut follows on the next turn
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
    this.turn++;
    if (!st.shownFacts.includes(GUIDED_MARK)) st.shownFacts.push(GUIDED_MARK); // first submit of a new game
    const facts = [...read];
    // The first line after the handle is the greeting, whatever it says: removes the dead end at the first gate.
    if (!facts.includes('greeting') && st.unlockedFragments.length === 0 && !st.shownFacts.includes('greeting') && /[\p{L}\p{N}]/u.test(input)) {
      facts.push('greeting');
    }
    const fresh = facts.filter((f) => !st.shownFacts.includes(f));
    for (const f of fresh) st.shownFacts.push(f);
    const result: SubmitResult = { facts, unlockedFragment: null };

    // One state machine. A lead is the first delivered fragment the player has not reported. While it is
    // open the delivery ladder is frozen and only the acceptance floor counts turns.
    const lead = this.currentLead();
    if (lead) {
      const group = groupOf(lead);
      if (group !== null && reportsGroup(input, group)) {
        this.accept(lead, result, false);
      } else {
        if (this.plausible(lead, input)) result.partial = lead.id;
        if (fresh.length === 0 || result.partial !== undefined) this.leadMisses++;
        if (this.leadMisses >= ACCEPT_FLOOR_AT) this.accept(lead, result, true);
      }
      if (!result.found) return result;
    }

    const have = new Set<FactKey>(st.shownFacts);
    if (st.unlockedFragments.length > 0) have.add('has-fragment');
    const gate = this.graph.gates.find(
      (g) =>
        !st.unlockedFragments.includes(g.unlocksFragment) &&
        g.requiredFacts.length > 0 &&
        g.requiredFacts.every((k) => have.has(k)),
    );
    if (gate) {
      result.unlockedFragment = this.unlock(gate.unlocksFragment);
      return result;
    }
    const pending = this.graph.gates.find((g) => !st.unlockedFragments.includes(g.unlocksFragment));
    // A line that only repeats facts already shown ("hello, anyone here?" again) is a miss too, or rule 8 breaks.
    // The turn that carried a finding is not a miss.
    if (!pending || fresh.length > 0 || result.found) return result;
    const n = (this.misses.get(pending.id) ?? 0) + 1;
    this.misses.set(pending.id, n);
    if (n < NUDGE_FRAGMENT_AT) return { ...result, nudge: { gate: pending.id, rung: n } };
    result.unlockedFragment = this.unlock(pending.unlocksFragment);
    return result;
  }

  private accept(lead: Fragment, result: SubmitResult, viaFloor: boolean): void {
    this.state.shownFacts.push(foundKey(lead.id));
    this.foundTurn = this.turn;
    this.leadMisses = 0;
    result.found = lead;
    if (viaFloor) result.viaFloor = true;
    delete result.partial;
  }

  /** A wrong line that still reads as a try at the open lead: a medium word, or a group-sized number that is not the group. */
  private plausible(lead: Fragment, input: string): boolean {
    if (/\bwhere\b/i.test(input)) return false; // a location ask delivers or reveals, it is not a guess
    const words =
      this.graph.caseId === NIGHT_DESK
        ? NIGHT_DESK_PARTIAL
        : this.graph.seed === WAKEFIELD_SEED
          ? [...WAKEFIELD_PARTIAL, ...PARTIAL_BY_MEDIUM[lead.medium]]
          : PARTIAL_BY_MEDIUM[lead.medium];
    const contract: Contract = { factKey: 'partial', keywords: words, phrases: [], phoneticCodes: [] };
    return extractFacts(input, [contract]).length > 0 || digitsOf(input).some((d) => d.length === 3);
  }

  private unlock(id: string): Fragment | null {
    const fragment = this.graph.fragments.find((f) => f.id === id) ?? null;
    if (!fragment) return null;
    this.state.unlockedFragments.push(fragment.id);
    this.state.currentBeat += 1;
    this.leadMisses = 0; // the lead's turns count from its delivery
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
    // Night desk's camera bluff is authored in its final-act.json (fa5.deny), so the line has one source.
    const text = permission === 'camera' && this.graph.caseId === NIGHT_DESK ? finalAct['fa5.deny'].text : BLUFFS[permission];
    return filterToken(text, this.denylist);
  }
}
