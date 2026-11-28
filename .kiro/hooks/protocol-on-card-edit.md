# Hook: protocol on card edit

- Trigger: save a character card or prompt template (`scripts/eval-gate.ts` CARDS, `cast/generate.ts`, `core/case/seeds/**/cards/*`).
- Action: `pnpm test cast/cast.test.ts cast/mock.test.ts cast/d1.test.ts core/filter` (prompt build, mock engine protocol, contact-string filter).
- Why not `--grep protocol`: vitest run has no `--grep` (it is ignored and the whole suite runs). `-t protocol` matches no test names. Files are named instead.
- Then run `pnpm eval-gate` by hand (needs WebGPU) for any wording change.
- Machine form: `protocol-on-card-edit.kiro.hook`.
