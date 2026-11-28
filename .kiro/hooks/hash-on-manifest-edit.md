# Hook: hash on manifest edit

- Trigger: save `public/manifest.json`.
- Action: `pnpm check-hashes` (runs `scripts/check-hashes.ts`: size and SHA-256 of each listed file under `.cache/weights`).
- Needs the weights on disk. Without them it reports missing files. For a format-only check: `pnpm check-hashes --format-only`.
- It does not fetch from R2. The task text said it does; the script reads local files.
- Machine form: `hash-on-manifest-edit.kiro.hook`.
