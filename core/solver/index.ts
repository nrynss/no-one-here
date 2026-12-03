import type { CaseGraph, FactKey, Fragment } from '../case/types.js';
import { playTyped } from './ladder.js';

export class UnsolvableCaseError extends Error {
  report?: SolverReport; // partial report, set by solve() so callers can inspect softLocks
}

export interface SolverReport {
  passed: boolean;
  gates: Array<{ id: string; solution: string; pass: boolean; path: string[] }>;
  softLocks: string[]; // state ids with no outgoing transition
  states: Array<{ id: string; transitions: string[] }>; // walked states and their outgoing moves
  reachesEnding: boolean; // the final state can reach an ending
  elapsed: number; // ms
}

// shortcut: fact sources are hardcoded here, not read from the graph. The player can always say hello and
// ask where the case file is kept; reporting a delivered fragment produces its `found:` fact. Upgrade when
// graphs carry their own fact producers (v2 generator). The typed walk below runs the real GameCore too.
/** Facts the player can always produce by talking. */
const ROOT_FACTS: FactKey[] = ['greeting', 'where-kept', 'mail-ask'];

const GROUP_RE = /\b(\d{3})\b/;

function groupOf(f: Fragment): string | null {
  return GROUP_RE.exec(f.value)?.[1] ?? null;
}

const TIME_RE = /\b(\d\d:\d\d)\b/;
const timeOf = (f: Fragment): string | null => TIME_RE.exec(f.value)?.[1] ?? null;

/** Reads the ordering rule from the clue printed in F1. Uses only fragments the walk unlocked,
 *  and needs every fragment of the case: a locked fragment cannot supply a group. */
function assemble(graph: CaseGraph, unlocked: ReadonlySet<string>): string | null {
  const open = graph.fragments.filter((f) => unlocked.has(f.id));
  if (open.length !== graph.fragments.length) return null;
  const f1 = open.find((f) => f.id === 'F1');
  if (!f1) return null;
  const parts = open.map((f) => ({ f, g: groupOf(f) }));
  if (parts.some((p) => p.g === null)) return null;
  let ordered = parts;
  if (/back to front/i.test(f1.value)) ordered = [...parts].reverse();
  else if (/alphabetical/i.test(f1.value))
    ordered = [...parts].sort((a, b) => a.f.medium.localeCompare(b.f.medium));
  else if (/clock/i.test(f1.value)) {
    // shortcut: plain string order of HH:MM, right while every call falls between 00:00 and 23:59 of one night
    // with no wrap past midnight (night-desk runs 00:07 to 03:58). Upgrade when a case straddles midnight.
    if (parts.some((p) => timeOf(p.f) === null)) return null;
    ordered = [...parts].sort((a, b) => timeOf(a.f)!.localeCompare(timeOf(b.f)!));
  } else if (!/printed order/i.test(f1.value)) return null;
  return ordered.map((p) => p.g).join('-');
}

export function solve(graph: CaseGraph): SolverReport {
  const t0 = Date.now();
  const facts = new Set<FactKey>(); // shown facts: none at start
  const unlocked = new Set<string>();
  const report: SolverReport = { passed: false, gates: [], softLocks: [], states: [], reachesEnding: false, elapsed: 0 };
  const fail = (msg: string): never => {
    report.elapsed = Date.now() - t0;
    const err = new UnsolvableCaseError(msg);
    err.report = report;
    throw err;
  };
  const fragIds = new Set(graph.fragments.map((f) => f.id));

  const available = (): FactKey[] => {
    const out = new Set<FactKey>(ROOT_FACTS);
    if (unlocked.size > 0) out.add('has-fragment');
    for (const id of unlocked) out.add(`found:${id}`);
    return [...out];
  };
  const reachable = (g: CaseGraph['gates'][number]): boolean => {
    const have = new Set(available());
    return g.requiredFacts.every((k) => have.has(k));
  };

  // Step 4: nothing may be reachable with no facts at all.
  for (const g of graph.gates) {
    if (g.requiredFacts.length === 0) {
      report.softLocks.push(`premature:${g.id}`);
    }
  }

  let step = 0;
  const path: string[] = [];
  while (unlocked.size < graph.gates.length) {
    const stateId = `S${step}`;
    const next = graph.gates.filter((g) => !unlocked.has(g.unlocksFragment) && reachable(g));
    // Gates reachable now must have all their facts available (step 4 by construction).
    report.states.push({ id: stateId, transitions: next.map((g) => g.id) });
    if (next.length === 0) {
      report.softLocks.push(stateId);
      fail(`soft-lock at ${stateId} (seed ${graph.seed})`);
    }
    const g = next[0]!; // BFS: take the first reachable gate per level
    for (const k of available()) facts.add(k);
    path.push(g.id);
    // A real, non-empty solution string; the typed walk below proves the parser opens every group.
    const ok = fragIds.has(g.unlocksFragment) && g.solution.trim().length > 0;
    report.gates.push({ id: g.id, solution: g.solution, pass: ok, path: [...path] });
    if (!ok) fail(`gate ${g.id} has empty solution or unlocks a missing fragment`);
    unlocked.add(g.unlocksFragment);
    step++;
  }

  if (report.softLocks.length > 0) fail(`premature gates: ${report.softLocks.join(',')}`);
  const code = assemble(graph, unlocked);
  // Final state: assembling the code lets the player dial, which leads to an ending.
  const finalTransitions = code === graph.relayCode && graph.endings.length > 0 ? ['dial'] : [];
  report.states.push({ id: `S${step}`, transitions: finalTransitions });
  report.reachesEnding = finalTransitions.length > 0;
  if (!report.reachesEnding) {
    report.softLocks.push(`S${step}`);
    fail(`final state cannot reach an ending (seed ${graph.seed})`);
  }
  try {
    playTyped(graph); // the parser, the lead, the dialer: typed solutions through digitsOf
  } catch (e) {
    fail((e as Error).message);
  }
  report.passed = code !== null && code === graph.relayCode && report.gates.every((x) => x.pass);
  if (!report.passed) fail(`relay code not assemblable (seed ${graph.seed})`);
  report.elapsed = Date.now() - t0;
  return report;
}
