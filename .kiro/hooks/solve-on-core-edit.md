# Hook: solve on core edit

- Trigger: save any file under `core/` or `scripts/solve.ts`.
- Action: `pnpm solve` (solver bot, seeds 0 to 99).
- Failure: a non-zero exit means a generated case is unsolvable. Stop and fix before going on. Do not edit the solver to pass.
- Machine form: `solve-on-core-edit.kiro.hook`.
