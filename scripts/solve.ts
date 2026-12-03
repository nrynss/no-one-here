// Runs generate + solve for seeds 0-99 and episode 2, writes solver-report.json, exits non-zero on any failure.
import { writeFileSync } from 'node:fs';
import { generate } from '../core/case/generator.js';
import { solveWithLadder } from '../core/solver/ladder.js';
import { solve, type SolverReport } from '../core/solver/index.js';

const results: Array<{ seed: number } & SolverReport> = [];
let failed = false;
// Wakefield seeds 0-99, then episode 2 (Night Desk, authored: seed 0 only). Seed 0 appears twice in the report, once per case.
const runs: Array<{ seed: number; caseId?: string }> = [...Array.from({ length: 100 }, (_, seed) => ({ seed })), { seed: 0, caseId: 'night-desk' }];
for (const { seed: s, caseId } of runs) {
  try {
    const graph = generate(s, caseId);
    solveWithLadder(graph); // rule 8: the ladder alone opens every gate
    results.push({ seed: s, ...solve(graph) });
  } catch (e) {
    failed = true;
    console.error(`seed ${s}${caseId ? ` (${caseId})` : ''}: ${(e as Error).message}`);
    results.push({ seed: s, passed: false, gates: [], softLocks: [], states: [], reachesEnding: false, elapsed: 0 });
  }
}
writeFileSync('solver-report.json', JSON.stringify(results, null, 2));
process.exit(failed || !results.every((r) => r.passed) ? 1 : 0);
