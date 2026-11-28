// Runs generate + solve for seeds 0-99, writes solver-report.json, exits non-zero on any failure.
import { writeFileSync } from 'node:fs';
import { generate } from '../core/case/generator.js';
import { solve, type SolverReport } from '../core/solver/index.js';

const results: Array<{ seed: number } & SolverReport> = [];
let failed = false;
for (let s = 0; s < 100; s++) {
  try {
    results.push({ seed: s, ...solve(generate(s)) });
  } catch (e) {
    failed = true;
    console.error(`seed ${s}: ${(e as Error).message}`);
    results.push({ seed: s, passed: false, gates: [], softLocks: [], states: [], reachesEnding: false, elapsed: 0 });
  }
}
writeFileSync('solver-report.json', JSON.stringify(results, null, 2));
process.exit(failed || !results.every((r) => r.passed) ? 1 : 0);
