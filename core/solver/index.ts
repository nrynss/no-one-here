import type { CaseGraph, FactKey, Fragment } from '../case/types.js';

export class UnsolvableCaseError extends Error {}

export interface SolverReport {
  passed: boolean;
  gates: Array<{ id: string; solution: string; pass: boolean; path: string[] }>;
  softLocks: string[]; // state ids with no outgoing transition
  elapsed: number; // ms
}

/** Facts the player can always produce by talking. */
const ROOT_FACTS: FactKey[] = ['greeting'];
/** Facts earned by unlocking fragments (F1 makes torch042 point at the site). */
const FRAGMENT_FACTS: Record<string, FactKey[]> = { F1: ['site-pointer'] };

const GROUP_RE = /\b(\d{3})\b/;

function groupOf(f: Fragment): string | null {
  return GROUP_RE.exec(f.value)?.[1] ?? null;
}

/** Reads the ordering rule from the clue printed in F1. */
function assemble(graph: CaseGraph): string | null {
  const f1 = graph.fragments.find((f) => f.id === 'F1');
  if (!f1) return null;
  const parts = graph.fragments.map((f) => ({ f, g: groupOf(f) }));
  if (parts.some((p) => p.g === null)) return null;
  let ordered = parts;
  if (/back to front/i.test(f1.value)) ordered = [...parts].reverse();
  else if (/alphabetical/i.test(f1.value))
    ordered = [...parts].sort((a, b) => a.f.medium.localeCompare(b.f.medium));
  else if (!/printed order/i.test(f1.value)) return null;
  return ordered.map((p) => p.g).join('-');
}

export function solve(graph: CaseGraph): SolverReport {
  const t0 = Date.now();
  const facts = new Set<FactKey>(); // shown facts: none at start
  const unlocked = new Set<string>();
  const report: SolverReport = { passed: false, gates: [], softLocks: [], elapsed: 0 };
  const fragIds = new Set(graph.fragments.map((f) => f.id));

  const available = (): FactKey[] => {
    const out = new Set<FactKey>(ROOT_FACTS);
    if (unlocked.size > 0) out.add('has-fragment');
    for (const id of unlocked) for (const k of FRAGMENT_FACTS[id] ?? []) out.add(k);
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
    if (next.length === 0) {
      report.softLocks.push(stateId);
      report.elapsed = Date.now() - t0;
      throw new UnsolvableCaseError(`soft-lock at ${stateId} (seed ${graph.seed})`);
    }
    const g = next[0]!; // BFS: take the first reachable gate per level
    for (const k of available()) facts.add(k);
    path.push(g.id);
    const ok = fragIds.has(g.unlocksFragment);
    report.gates.push({ id: g.id, solution: g.solution, pass: ok, path: [...path] });
    if (!ok) throw new UnsolvableCaseError(`gate ${g.id} unlocks missing fragment`);
    unlocked.add(g.unlocksFragment);
    step++;
  }

  if (report.softLocks.length > 0) {
    throw new UnsolvableCaseError(`premature gates: ${report.softLocks.join(',')}`);
  }
  const code = assemble(graph);
  report.passed = code !== null && code === graph.relayCode && report.gates.every((x) => x.pass);
  if (!report.passed) throw new UnsolvableCaseError(`relay code not assemblable (seed ${graph.seed})`);
  report.elapsed = Date.now() - t0;
  return report;
}
